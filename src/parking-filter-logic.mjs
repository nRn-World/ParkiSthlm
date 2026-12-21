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
  return normalize(`${place.name ?? ""} ${place.address ?? ""} ${place.area ?? ""} ${place.kind ?? ""} ${tariff}`);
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
