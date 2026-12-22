export interface ParkingFilterPlace {
  name?: string;
  /** Alternative spellings from the source, searchable but not shown as a card. */
  searchTerms?: string;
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

export interface SearchPlan {
  /** The phrase that has hits – identical to the query unless it is partial. */
  phrase: string;
  /** True when tokens had to be dropped for the list to find anything. */
  partial: boolean;
  /** The words that no record contains, as written by the user. */
  dropped: string[];
}

/**
 * Drops tokens that no record contains so a single unknown word cannot silence
 * a whole search, and reports what actually matched.
 */
export function buildSearchPlan<T extends ParkingFilterPlace>(
  places: T[],
  query: string,
): SearchPlan;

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
