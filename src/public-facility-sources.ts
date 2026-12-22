// Publika pris- och adressuppgifter för anläggningar som stadens egna API
// inte täcker. Alla belopp är lästa på anläggningens egen sida den 12-19
// december 2026 och anges med källan – inget pris är påhittat, och den som
// saknar publik taxa får tetap "Pris ej verifierat" med en förklaring som
// säger vilken källa som saknar uppgiften i stället för att se ut som
// saknad data.
import type { ParkingPlace } from "./data";

// Enkel spegelning av garage-känningen i App.tsx – modulen får inte importera
// från appfilen, så benämningen hålls här i stället.
function isGarageName(value: string | undefined): boolean {
  return /garage|garaget|p-hus|phus|parkeringhus|parkeringshus/i.test(value ?? "");
}

export const PUBLIC_SOURCES_CHECKED = "2026-12-19";

type PublicFacilitySource = {
  /** Matchar anläggningens namn i källan. */
  match: RegExp;
  operator?: string;
  address?: string;
  area?: string;
  priceText?: string;
  /** Vad källan säger att anläggningen är – Hiltons egen sida: täckt garage. */
  kind?: ParkingPlace["kind"];
  ownCharge?: string;
  rateList?: string[];
  rateSource?: string;
  facilityUrl?: string;
  note?: string;
};

export const PUBLIC_FACILITY_SOURCES: PublicFacilitySource[] = [
  {
    // parkaden.se – Parkaden AB:s egen prisida (NK Parkering / Parkaden).
    match: /^p(arkaden|-hus parkaden)/i,
    operator: "Parkaden AB",
    address: "Regeringsgatan 47-55",
    ownCharge: "26 kr/10 min",
    priceText: "26 kr/10 min (vardag 10-16) · max 620 kr/dygn",
    rateList: [
      "Vardag 10:00-16:00 26 kr/10 min",
      "Vardag övrig tid 22 kr/10 min",
      "Helg och helgdag 20 kr/10 min",
      "Kväll 19:00-24:00 80 kr/kväll",
      "Max 620 kr/dygn (en utfart)",
    ],
    rateSource: "Parkaden AB (parkaden.se)",
    facilityUrl: "https://www.parkaden.se/nk-parkering",
    note: "Pris enligt Parkaden AB:s publicerade prislista (hämtad 2026-12-19). Öppet alla dagar 06:00-24:00, fri höjd 2,20 m. Infart Regeringsgatan 47-55 och Malmskillnadsgatan 38.",
  },
  {
    // hilton.com – hotellets egen informationssida om garaget.
    match: /^hilton slussen$/i,
    operator: "Hilton Stockholm Slussen",
    address: "Guldgränd 8",
    area: "Södermalm",
    kind: "garage",
    ownCharge: "525 kr/dygn",
    priceText: "525 kr/dygn enligt Hilton",
    rateList: [
      "Gästparkering (self-parking) 525 kr/dygn",
      "1-3 timmar 200 kr",
      "3-6 timmar 400 kr",
      "6-9 timmar 600 kr",
      "24 timmar 900 kr",
    ],
    rateSource: "Hilton Stockholm Slussen (hilton.com)",
    facilityUrl: "https://www.hilton.com/en/hotels/stoslhi-hilton-stockholm-slussen/hotel-info/",
    note: "Parkering enligt Hilton Stockholm Slussen (hämtad 2026-12-19). Två publika belopp från samma källa: 525 kr/dygn för gästparkering (self-parking, täckt garage) och timstegen 200/400/600 kr för 1-3/3-6/6-9 timmar med 900 kr för hela 24 timmar – timsteget prissätter ett besök, dygnspriset en övernattning. Hotellets garage vid Guldgränd 8; adressen saknades i kartdatan. Skyltningen på platsen gäller alltid.",
  },
  {
    // helio.se – endast månadshyra för garageplats publiceras, ingen besökstaxa.
    match: /^helio slussen/i,
    operator: "Helio",
    address: "Peter Myndes Backe 16",
    area: "Slussen",
    note: "Helio Slussen publicerar endast månadshyra för garageplats (Peter Myndes Backe 16), ingen besökstaxa – avgiften anges vid infarten.",
  },
  {
    // Öppna data för P-hus Slussen finns inte i stadens förteckning.
    match: /^p-hus slussen$/i,
    operator: "Stockholm Parkering",
    note: "Stockholm Parkering står som operatör i OpenStreetMap men anläggningen finns inte i stadens publika förteckning över besöksparkering – därför ingen verifierad taxa. Adress saknas i källan.",
  },
];

// Meningen "priset är inte verifierat" får inte stå kvar på en anläggning som
// precis fått sitt publicerade pris – då motsäger detaljen sig själv.
const CONTRADICTORY_NOTE_PATTERNS = [
  /Pris är inte verifierat[^.]*\.?/gi,
  /Pris saknas eller är osäkert i OpenStreetMap[^.]*\.?/gi,
  /Parkeringens avgift är inte verifierad[^.]*\.?/gi,
  /Ingen parkeringsavgift publiceras i källan[^.]*\.?/gi,
  /Avgift är inte verifierad[^.]*\.?/gi,
];

function dropContradictoryNotes(text: string): string {
  return CONTRADICTORY_NOTE_PATTERNS
    .reduce((value, pattern) => value.replace(pattern, ""), text)
    .replace(/\s{2,}/g, " ")
    .replace(/(^|[.!?])\s+(?=\.)/g, "$1 ")
    .trim();
}

function lacksPublishedCharge(place: ParkingPlace): boolean {
  const text = (place.priceText ?? "").trim();
  return !text || /pris ej|ej verifierat|pris saknas|ej rapporterat|osäkert/i.test(text);
}

export function applyPublicFacilitySource(place: ParkingPlace): ParkingPlace {
  // Stadens egna API-uppgifter och gatuföreskrifter är redigare än den här
  // tabellen och får aldrig skrivas över.
  if (place.source === "stockholm-open-data" || place.source === "api") return place;
  const entry = PUBLIC_FACILITY_SOURCES.find((candidate) => candidate.match.test((place.name ?? "").trim()));
  if (!entry) return place;
  const merged: ParkingPlace = {
    ...place,
    operator: place.operator ?? entry.operator,
    address: /[0-9]/.test(place.address ?? "") ? place.address : (entry.address ?? place.address),
    area: (place.area ?? "").trim().toLowerCase() === "stockholm" ? (entry.area ?? place.area) : place.area,
    // Källan (Hiltons egen sida) säger att platsen är ett garage – då är inte
    // OpenStreetMaps antagande om en öppen yta får inte längre bestämma etiketten.
    ...(entry.kind && !isGarageName(place.name) && place.kind !== "garage" ? { kind: entry.kind } : null),
  };
  // Ett pris som redan finns i källan behålls – tabellen fyller bara luckor.
  if (lacksPublishedCharge(place)) {
    if (entry.priceText) merged.priceText = entry.priceText;
    if (entry.ownCharge) merged.ownCharge = entry.ownCharge;
    if (entry.rateList) merged.rateList = entry.rateList;
    if (entry.rateSource) merged.rateSource = entry.rateSource;
    if (entry.facilityUrl) merged.facilityUrl = entry.facilityUrl;
  }
  let baseNote = (merged.note ?? "").trim();
  const hasPublishedPrice = Boolean(entry.priceText || entry.rateList);
  if (hasPublishedPrice) baseNote = dropContradictoryNotes(baseNote);
  // Ett abonnemangspris är inte ingen timtaxa: meningen får inte påstå att allt är
  // okänt när månadspriset just är känt och citerat.
  if (!entry.priceText && entry.rateList?.length) {
    baseNote = baseNote.replace(/Parkeringens avgift är inte verifierad i källan\./gi, "Timtaxa publiceras inte – priset nedan gäller abonnemang.").trim();
  }
  if (entry.note && !baseNote.includes(entry.note.slice(0, 40))) {
    merged.note = [baseNote, entry.note].filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
  }
  return merged;
}

export function applyPublicFacilitySources(places: ParkingPlace[]): ParkingPlace[] {
  return places.map((place) => applyPublicFacilitySource(place));
}
