import assert from "node:assert/strict";
import { buildSearchPlan, matchesParkingFilters, matchesSearchText, parseSearchQuery, searchRelevance } from "../src/parking-filter-logic.mjs";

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
