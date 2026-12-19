const normalize = (value) => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .trim();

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
  if (query.trim()) {
    const tariff = place.tariff ? `taxa ${place.tariff}` : "gratis";
    const haystack = normalize(`${place.name ?? ""} ${place.address ?? ""} ${place.area ?? ""} ${place.kind ?? ""} ${tariff}`);
    if (!haystack.includes(normalize(query))) return false;
  }
  return true;
}
