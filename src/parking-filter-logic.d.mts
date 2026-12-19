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

export function matchesParkingFilters<T extends ParkingFilterPlace>(
  place: T,
  options?: ParkingFilterOptions<T>,
): boolean;
