import assert from "node:assert/strict";
import { matchesParkingFilters } from "../src/parking-filter-logic.mjs";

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
console.log("Alla 12 kompositionstester för parkeringsfilter godkända.");
