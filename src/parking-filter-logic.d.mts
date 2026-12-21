export interface ParkingFilterPlace {
  name?: string;
  address?: string;
  area?: string;
  kind?: string;
  tariff?: number | null;
  free?: boolean;
}

export interface ParkingFilterOptions<T extends ParkingFilterPlace> {
  matchesCategory?: (place: T) => boolean;
  freeOnly?: boolean;
  selectedArea?: string;
  query?: string;
}

export interface ParsedSearchQuery {
  tariff: number | null;
  filter: "free" | "garage" | "street" | "disabled" | "ev" | "mc" | "resident" | null;
  text: string;
}

export function matchesParkingFilters<T extends ParkingFilterPlace>(
  place: T,
  options?: ParkingFilterOptions<T>,
): boolean;

export function matchesSearchText<T extends ParkingFilterPlace>(
  place: T,
  query: string,
): boolean;

export function parseSearchQuery(raw: string): ParsedSearchQuery;

export function searchRelevance<T extends ParkingFilterPlace>(
  place: T,
  query: string,
): number;

/** Removes a leading filter word and keeps the place part as written. */
export function stripSearchFilterWord(raw: string): string;
