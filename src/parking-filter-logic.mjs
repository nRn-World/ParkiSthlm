const normalize = (value) => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .trim();

function commonPrefixLength(a, b) {
  const limit = Math.min(a.length, b.length);
  let index = 0;
  while (index < limit && a[index] === b[index]) index += 1;
  return index;
}

function haystackFor(place) {
  const tariff = place.tariff ? `taxa ${place.tariff}` : "gratis";
  return normalize(`${place.name ?? ""} ${place.address ?? ""} ${place.area ?? ""} ${place.kind ?? ""} ${place.searchTerms ?? ""} ${tariff}`);
}

/**
 * Free-text match that never fabricates a hit and never gives up too early:
 * the whole phrase must match, or every word must match some word in the
 * place (exact, containing, or with a shared prefix of at least 5 characters –
 * "Konserthus" matches "Konserthusgaraget", "Vasastaden" matches "Vasastan").
 */
export function matchesSearchText(place, query) {
  const needle = normalize(query);
  if (!needle) return true;
  const haystack = haystackFor(place);
  if (haystack.includes(needle)) return true;
  const words = haystack.split(/[^a-z0-9]+/).filter(Boolean);
  return needle.split(/\s+/).every((token) => words.some((word) => {
    // Hela ordet i trädet eller trädet i ordet (direkt), annars ett långt
    // gemensamt prefix. Inget omvänt "sökordet innehåller ordet" – annars
    // matchar "Konserthusgaraget" alla garage via ordet "garage" i hönset.
    if (word.includes(token)) return true;
    if (word.length < 5 || token.length < 5) return false;
    return commonPrefixLength(word, token) >= 7;
  }));
}

/**
 * One token that no record contains must not silence a whole search. If the
 * full phrase finds nothing, drop the least-weighted token (then two) and
 * report the phrase that actually matched, so the UI can say it out loud
 * instead of showing an empty list. Nothing is guessed: the candidate must
 * still contain a real word of three letters or more and hit 1-40 places.
 */
export function buildSearchPlan(places, query) {
  const phrase = String(query ?? "").trim();
  const tokens = phrase.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || places.some((place) => matchesSearchText(place, phrase))) {
    return { phrase, partial: false, dropped: [] };
  }
  // Ett ord som bara finns i söktexten (t.ex. "RB" i "RB Ymer") får inte släppas
  // tyst: då står "Ymer" (en gata) för en plats som inte finns. Bara siffror
  // (husnummer) och ord som förekommer som hela ord i förteckningen får släppas.
  const wordsInRecords = new Set();
  for (const place of places) {
    for (const word of haystackFor(place).split(/[^\p{L}\p{N}]+/u)) {
      if (word) wordsInRecords.add(word);
    }
  }
  const droppable = (token) => /^\d+$/.test(token) || wordsInRecords.has(normalize(token));
  const tries = [];
  for (let i = 0; i < tokens.length; i += 1) tries.push([i]);
  if (tokens.length > 2) {
    for (let i = 0; i < tokens.length; i += 1) {
      for (let j = i + 1; j < tokens.length; j += 1) tries.push([i, j]);
    }
  }
  const weight = (indices) => indices.reduce((sum, index) => sum + tokens[index].length, 0);
  tries.sort((first, second) => weight(first) - weight(second) || first.length - second.length);
  for (const drop of tries) {
    if (!drop.every((index) => droppable(tokens[index]))) continue;
    const candidate = tokens.filter((_, index) => !drop.includes(index)).join(" ");
    if (!candidate.split(/\s+/).some((token) => token.length >= 3)) continue;
    const hits = places.filter((place) => matchesSearchText(place, candidate));
    if (hits.length > 0 && hits.length <= 40) {
      return { phrase: candidate, partial: true, dropped: drop.map((index) => tokens[index]) };
    }
  }
  return { phrase, partial: false, dropped: [] };
}

const FILTER_SYNONYMS = {
  gratis: "free",
  "gratis parkering": "free",
  garage: "garage",
  parkeringsgarage: "garage",
  gata: "street",
  gatuparkering: "street",
  handikapp: "disabled",
  handikapparkering: "disabled",
  rorelsehindrad: "disabled",
  elbil: "ev",
  laddplats: "ev",
  ladda: "ev",
  el: "ev",
  ev: "ev",
  mc: "mc",
  motorcykel: "mc",
  "mc parkering": "mc",
  motorcykelparkering: "mc",
  boende: "resident",
  boendeparkering: "resident",
  resident: "resident",
};

// Ord som inte är en platsdel ("gratis nu" ska bli bara gratisfiltret).
const SEARCH_STOPWORDS = new Set(["nu", "idag", "har"]);

/**
 * Splits a search string into an optional tariff, an optional quick-filter
 * word and the remaining place text: "Gratis Sveavägen" → free + "sveavägen",
 * "Garage Vasastaden" → garage + "vasastaden", "Gratis nu" → free only.
 * Never invents a filter the user did not type.
 */
export function parseSearchQuery(raw) {
  const value = normalize(raw);
  if (!value) return { tariff: null, filter: null, text: "" };
  const tariffMatch = value.match(/^taxa\s*([1-5])$/);
  if (tariffMatch) return { tariff: Number(tariffMatch[1]), filter: null, text: "" };
  const exactFilter = FILTER_SYNONYMS[value];
  if (exactFilter) return { tariff: null, filter: exactFilter, text: "" };
  const words = value.split(/\s+/);
  const filter = FILTER_SYNONYMS[words[0]];
  if (filter) {
    const rest = words.slice(1).filter((word) => !SEARCH_STOPWORDS.has(word)).join(" ");
    return { tariff: null, filter, text: rest };
  }
  return { tariff: null, filter: null, text: value };
}

/**
 * Relevance for a free-text search: an exact place name beats a name that
 * starts with the query, which beats a name containing it; everything else
 * that matched (address, area, kind) ranks last. Ties are broken by distance
 * by the caller.
 */
export function searchRelevance(place, query) {
  const needle = normalize(query);
  if (!needle) return 0;
  const name = normalize(place.name ?? "");
  if (!name) return 3;
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  if (needle.length >= 5 && name.split(/\s+/).some((word) => commonPrefixLength(word, needle) >= 5)) return 1;
  if (name.includes(needle)) return 2;
  return 3;
}

/**
 * Shared AND-composition for type/category, free-only, area, and free-text search.
 * A filter is inactive only when its input is explicitly empty/default.
 */
export function matchesParkingFilters(place, {
  matchesCategory = () => true,
  freeOnly = false,
  selectedArea = "all",
  query = "",
} = {}) {
  if (!matchesCategory(place)) return false;
  if (freeOnly && place.free !== true) return false;
  if (selectedArea !== "all") {
    const areaNeedle = normalize(selectedArea);
    if (!normalize(place.area ?? "").includes(areaNeedle)
      && !normalize(place.address ?? "").includes(areaNeedle)) return false;
  }
  if (!matchesSearchText(place, query)) return false;
  return true;
}

/**
 * Tar bort filterordet som inleder en sökning och lämnar platsdelen som den
 * skrevs: "Garage Vasastaden" → "Vasastaden", "gratis nu" → "", "Sveavägen" →
 * "Sveavägen". Skiftläget bevaras – användarens egen text får stå kvar i
 * sökfältet i stället för att skrivas om till små bokstäver.
 */
export function stripSearchFilterWord(raw) {
  const value = (raw ?? "").trim();
  if (!value) return "";
  const words = value.split(/\s+/);
  if (words.length < 2) return normalize(value) in FILTER_SYNONYMS ? "" : value;
  if (!FILTER_SYNONYMS[normalize(words[0])]) return value;
  return words
    .slice(1)
    .filter((word) => !SEARCH_STOPWORDS.has(normalize(word)))
    .join(" ");
}
