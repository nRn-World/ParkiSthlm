import assert from "node:assert/strict";
import { buildSearchPlan, isSameSpot, matchesParkingFilters, matchesPlaceTypeFilters, matchesSearchText, mergeSameSpot, mergeSameSpotMatches, parseSearchQuery, searchRelevance } from "../src/parking-filter-logic.mjs";

const isGarage = (place) => place.kind === "garage";
const isEv = (place) => (place.evSpaces ?? 0) > 0;
const isEv150 = (place) => (place.evSpaces ?? 0) > 0 && (place.maxPowerKw ?? 0) >= 150;
const isStreet = (place) => place.kind === "street";
const garageVasastan = { name: "P-hus", address: "Odengatan 1", area: "Vasastaden", kind: "garage", free: false };
const freeEv = { name: "Laddplats", address: "Sveavägen", area: "Norrmalm", kind: "street", free: true, evSpaces: 2 };
const paidEv = { ...freeEv, free: false };
const fastEv = { ...paidEv, maxPowerKw: 150 };
const slowEv = { ...paidEv, maxPowerKw: 22 };
const freeStreet = { name: "Gatuparkering", address: "Sveavägen 20", area: "Norrmalm", kind: "street", free: true };

assert.equal(matchesParkingFilters(garageVasastan, { matchesCategory: isGarage, selectedArea: "Vasastaden" }), true, "Garage AND Vasastaden");
assert.equal(matchesParkingFilters({ ...garageVasastan, area: "Södermalm" }, { matchesCategory: isGarage, selectedArea: "Vasastaden" }), false, "area is an AND constraint");
assert.equal(matchesParkingFilters(freeEv, { matchesCategory: isEv, freeOnly: true }), true, "Free AND EV");
assert.equal(matchesParkingFilters(paidEv, { matchesCategory: isEv, freeOnly: true }), false, "paid EV excluded by free filter");
assert.equal(matchesParkingFilters(fastEv, { matchesCategory: isEv150 }), true, "EV at least 150 kW");
assert.equal(matchesParkingFilters(slowEv, { matchesCategory: isEv150 }), false, "EV below 150 kW excluded");
assert.equal(matchesParkingFilters(freeStreet, { matchesCategory: isStreet, freeOnly: true, query: "Sveavägen" }), true, "free + street search + category");
assert.equal(matchesParkingFilters({ ...freeStreet, free: false }, { matchesCategory: isStreet, freeOnly: true, query: "Sveavägen" }), false, "search result must satisfy free condition too");
assert.equal(matchesParkingFilters(freeEv, { matchesCategory: isEv, freeOnly: true, query: "Sveavägen", selectedArea: "Norrmalm" }), true, "all active predicates are ANDed");
assert.equal(matchesParkingFilters(freeEv, { matchesCategory: isEv, freeOnly: true, query: "wrong place", selectedArea: "Norrmalm" }), false, "query cannot replace other predicates");
assert.equal(matchesParkingFilters(freeEv, { matchesCategory: isEv, freeOnly: true }), true, "removing area/search preserves remaining filters");
assert.equal(matchesParkingFilters(freeEv), true, "reset/default has no active restrictions");

// --- matchesSearchText: ordvis träff i stället för hela frasen ---
const konserthus = { name: "Konserthusgaraget", address: "Klarabergsviadukten 7", area: "Norrmalm", kind: "garage", tariff: 1 };
assert.equal(matchesSearchText(konserthus, "Konserthuset"), true, "namn med gemensamt prefix (Konserthuset ~ Konserthusgaraget)");
assert.equal(matchesSearchText(konserthus, "konserthus vasastan"), false, "alla ord måste matcha (AND per ord)");
assert.equal(matchesSearchText({ ...garageVasastan, area: "Vasastan" }, "Garage Vasastaden"), true, "ordet vasastaden matchar vasastan via prefix");
assert.equal(matchesSearchText(freeStreet, "sveavagen 20"), true, "fras som delsträng");
assert.equal(matchesSearchText(freeStreet, "nacka"), false, "ihopfallande ord får inte gissa fram träffar");
assert.equal(matchesSearchText(freeStreet, ""), true, "tom söktext matchar allt");
assert.equal(matchesSearchText(garageVasastan, "Konserthusgaraget"), false, "garageord i sökordet får inte träffa alla garagen");
assert.equal(matchesSearchText({ name: "Parkando", address: "Parkvägen 1", area: "Solna", kind: "garage" }, "Parkaden"), false, "närliggande men skilda namn är inte dubbletter");

// --- parseSearchQuery: filterord + plats, aldrig påhittade filter ---
assert.deepEqual(parseSearchQuery("Gratis Sveavägen"), { tariff: null, filter: "free", text: "sveavagen" }, "Gratis + gata");
assert.deepEqual(parseSearchQuery("Garage Vasastaden"), { tariff: null, filter: "garage", text: "vasastaden" }, "Garage + område");
assert.deepEqual(parseSearchQuery("gratis nu"), { tariff: null, filter: "free", text: "" }, "'nu' är inte en plats");
assert.deepEqual(parseSearchQuery("RB Ymer"), { tariff: null, filter: null, text: "rb ymer" }, "vanlig söktext rör sig inte");
assert.deepEqual(parseSearchQuery("Taxa 3"), { tariff: 3, filter: null, text: "" }, "taxa som helt ord");
assert.deepEqual(parseSearchQuery("elbil"), { tariff: null, filter: "ev", text: "" }, "bart filterord");
assert.deepEqual(parseSearchQuery("Konserthuset"), { tariff: null, filter: null, text: "konserthuset" }, "platsnamn lämnas som text");

// --- searchRelevance: rätt plats först ---
assert.equal(searchRelevance({ name: "Konserthusgaraget" }, "Konserthus"), 1, "namn som börjar på sökordet rangeras högt");
assert.equal(searchRelevance({ name: "Konserthusgaraget" }, "Konserthusgaraget"), 0, "exakt lika");
assert.equal(searchRelevance({ name: "Konserthusgaraget" }, "Konserthus g"), 1, "namn som börjar på prefixet rangeras högt");
assert.ok(searchRelevance({ name: "Konserthusgaraget" }, "Konserth") < searchRelevance({ name: "Klarabergsviadukten" }, "Konserth"), "namnträff slår adressträff");

// --- buildSearchPlan: okända namn ger ingen ersättningsträff ---
const ymervagen = { name: "Publik laddning", address: "Ymervägen 55", area: "Djursholm", kind: "charger", free: false };
const hornsgatan = { name: "Hornsgatan", address: "Hornsgatan 15", area: "Södermalm", kind: "street", free: false };
assert.equal(buildSearchPlan([ymervagen], "RB Ymer").partial, false, "okänt ord (RB) släpps inte tyst – 'Ymer' är inte 'RB Ymer'");
assert.equal(buildSearchPlan([ymervagen], "RB Ymer").phrase, "RB Ymer", "frasen förblir den sökta");
assert.equal(buildSearchPlan([hornsgatan, ymervagen], "Hornsgatan 15").partial, false, "fullt matchande fras är inte partiell");
assert.deepEqual(buildSearchPlan([hornsgatan, ymervagen], "Hornsgatan 99"), { phrase: "Hornsgatan", partial: true, dropped: ["99"] }, "husnummer får släppas, så adressen visar gatan");

console.log("Alla kompositionstester för parkeringsfilter godkända.");

// --- Garage + Gata: platstyperna är alternativ (ELLER), attribut fortsatt OCH ---
const typeArgs = { isGarage, isStreet };
const konserthusGarage = { name: "Konserthusgaraget", address: "Klarabergsviadukten 7", area: "Norrmalm", kind: "garage", free: false };
const sveavagenStreet = { name: "Gatuparkering", address: "Sveavägen 20", area: "Norrmalm", kind: "street", free: false };
const spangaGata = { name: "Spånga torg", address: "Skrytetorpsvägen", area: "Spånga", kind: "street", free: true };
assert.equal(matchesPlaceTypeFilters(konserthusGarage, ["garage", "street"], typeArgs), true, "Garage + Gata visar garage");
assert.equal(matchesPlaceTypeFilters(sveavagenStreet, ["garage", "street"], typeArgs), true, "Garage + Gata visar gatuparkering");
assert.equal(matchesPlaceTypeFilters(spangaGata, ["garage", "street"], typeArgs), true, "Garage + Gata visar gatuparkering utan garage");
assert.equal(matchesPlaceTypeFilters(konserthusGarage, ["garage"], typeArgs), true, "Garage ensamt");
assert.equal(matchesPlaceTypeFilters(sveavagenStreet, ["garage"], typeArgs), false, "Garage ensamt utesluter gata");
assert.equal(matchesPlaceTypeFilters(konserthusGarage, ["street"], typeArgs), false, "Gata ensamt utesluter garage");
assert.equal(matchesPlaceTypeFilters(konserthusGarage, [], typeArgs), true, "inga filter");
assert.equal(matchesPlaceTypeFilters(konserthusGarage, ["free"], typeArgs), true, "attributfilter påverkar inte typregeln");
// Attributfilter fortsätter kombineras med OCH: Garage + Elbil och Gata + Elbil oförändrade.
assert.equal(matchesParkingFilters(paidEv, { matchesCategory: (place) => matchesPlaceTypeFilters(place, ["garage", "ev"], typeArgs) && isEv(place) }), false, "Garage + Elbil: gatuladdplats är inte garage");
assert.equal(matchesParkingFilters(paidEv, { matchesCategory: (place) => matchesPlaceTypeFilters(place, ["street"], typeArgs) && isEv(place) }), true, "Gata + Elbil: gatuladdplats visas");
assert.equal(matchesParkingFilters(freeStreet, { matchesCategory: (place) => matchesPlaceTypeFilters(place, ["garage", "street"], typeArgs) && place.free === true }), true, "Garage + Gata + Gratis: gratis gatuplats");
assert.equal(matchesParkingFilters(sveavagenStreet, { matchesCategory: (place) => matchesPlaceTypeFilters(place, ["garage", "street"], typeArgs) && place.free === true }), false, "Garage + Gata + Gratis: betald gatuplats utesluts");

// --- Samma plats nära Spånga IP (adress = namn, oeniga källor); samma namn men olika typ = två kort ---
const spangaOsm = { id: "osm-spanga", name: "Spånga torg", address: "Adress saknas", area: "Stockholm", source: "osm", kind: "surface", free: true, priceText: "Avgiftsfri enligt OpenStreetMap", note: "Markerad som avgiftsfri i OpenStreetMap.", lat: 59.381661, lng: 17.897631 };
const spangaCity = { id: "city-spanga", name: "Spånga Torg", address: "Spånga Torg", area: "Stockholms stad · Solhem", source: "stockholm-open-data", kind: "street", free: true, disabledSpaces: 1, priceText: "Taxa enligt Stockholms stad: avgiftsfri", note: "Föreskrift: 0180 2008-09109", lat: 59.381556, lng: 17.8976545 };
const sotingOsm = { id: "osm-soting", name: "Parkering Sotingeplan", address: "Sotingeplan", area: "Spånga", source: "osm", kind: "surface", free: false, priceText: "Pris ej verifierat", note: "OpenStreetMap anger att avgift finns men uppger inget belopp.", lat: 59.39189, lng: 17.906056 };
const sotingCity = { id: "city-soting", name: "Parkering för rörelsehindrade", address: "Sotingeplan", area: "Stockholms stad · Tensta", source: "stockholm-open-data", kind: "street", free: true, disabledSpaces: 1, priceText: "Taxa enligt Stockholms stad: avgiftsfri", note: "Föreskrift: 0180 2025-06361", lat: 59.3922335, lng: 17.905766 };
const spangaTorgvag = { id: "city-torgvag", name: "Avgiftsfri parkering", address: "Spånga Torgväg", area: "Stockholms stad · Solhem", source: "stockholm-open-data", kind: "street", free: true, lat: 59.38111, lng: 17.89807 };
assert.equal(isSameSpot(spangaOsm, spangaCity), false, "Spånga torg (allmän yta, Stockholm) och Spånga Torg (gata + handikapp, Solhem) är två kort");
assert.equal(isSameSpot(spangaOsm, { ...spangaOsm, id: "osm-spanga-2" }), true, "samma namn och samma typ är en dubblett");
assert.equal(isSameSpot(sotingOsm, sotingCity), true, "Parkering Sotingeplan och rörelsehindrad-kortet på Sotingeplan");
assert.equal(isSameSpot(spangaOsm, sotingOsm), false, "olika platser slås inte ihop");
assert.equal(isSameSpot(spangaTorgvag, { ...spangaTorgvag, id: "x" }), false, "generiskt namn slås inte ihop");
assert.equal(isSameSpot(spangaOsm, { ...spangaCity, lat: 59.3900, lng: 17.9000 }), false, "samma namn men över 100 m är en annan plats");
const soting = mergeSameSpot(sotingOsm, sotingCity);
assert.equal(soting.name, "Parkering Sotingeplan", "generiskt namn byts mot riktigt namn");
assert.equal(soting.free, false, "oeniga källor: inte gratis");
assert.match(soting.priceText, /^Pris osäkert/, "oeniga källor: pris osäkert");
assert.match(soting.note, /Källorna är oense om avgiften/, "båda påståendena står i noten");
assert.equal(soting.disabledSpaces, 1, "rörelsehindrat behålls även vid oenighet");
const listed = mergeSameSpotMatches([
  { place: spangaOsm, distance: 0.74 },
  { place: sotingOsm, distance: 0.52 },
  { place: spangaTorgvag, distance: 0.76 },
  { place: spangaCity, distance: 0.75 },
  { place: sotingCity, distance: 0.56 },
]);
assert.equal(listed.length, 4, "fem kort blir fyra platser: Spånga torg och Spånga Torg är två kort, Sotingeplan ett");
assert.equal(listed[0].place.name, "Spånga torg", "ordningen följer första förekomsten");
assert.equal(listed[1].place.name, "Parkering Sotingeplan", "Sotingeplan blir ett kort");
assert.equal(listed[1].distance, 0.52, "första avståndet behålls");
assert.equal(listed[3].place.name, "Spånga Torg", "Spånga Torg (Solhem) är ett eget kort");

// --- Arlanda P1: två namn för samma långtidsparkering ---
const p1Ocm = { id: "ocm-p1", name: "P1 Långtidsparkering", address: "Stockholm Arlanda Airport", area: "Stockholm-Arlanda", source: "ocm", kind: "charger", free: false, priceText: "Pris osäkert", lat: 59.6498, lng: 17.9302 };
const p1Osm = { id: "osm-p1", name: "Långtidsparkering P1", address: "Stockholm", area: "Stockholm", source: "osm", kind: "surface", free: false, priceText: "Pris ej verifierat", lat: 59.6512, lng: 17.9288 };
const p2Beta = { id: "ocm-p2", name: "P2 Beta Långtidsparkering", address: "Stockholm Arlanda Airport", area: "Stockholm-Arlanda", source: "ocm", kind: "charger", free: false, priceText: "SEK 899/week", lat: 59.6525, lng: 17.9305 };
assert.equal(isSameSpot(p1Ocm, p1Osm), true, "P1 Långtidsparkering och Långtidsparkering P1 är samma anläggning");
assert.equal(isSameSpot(p1Ocm, p2Beta), false, "P2 Beta är inte P1");
assert.equal(isSameSpot(p1Ocm, { ...p1Osm, lat: 59.70, lng: 17.95 }), false, "P1 över 1 km bort slås inte ihop");
// Källnamnet från OCM (med "vid E4 och avfart 180") ska också slås ihop med P1-posten.
const p1OcmRaw = { ...p1Ocm, id: "ocm-p1-raw", name: "P1 Långtidsparkering vid E4 och avfart 180" };
assert.equal(isSameSpot(p1OcmRaw, p1Osm), true, "P1 med källans fulla namn slås ihop med P1-posten");
const p1Merged = mergeSameSpot(p1Ocm, p1Osm);
assert.equal(p1Merged.name, "P1 Långtidsparkering", "ett rent namn");
assert.equal(p1Merged.priceText, "Pris osäkert", "pris osäkert behålls när båda saknar verifierat pris");

console.log("parking filter logic tests passed");
