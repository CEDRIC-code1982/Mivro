/**
 * @file useGeocodeQuery.ts
 * @description TanStack Query hook for address search.
 *
 *              - Built-in 400ms debouncing
 *              - 1 min cache
 *              - Retry 2x (except 429 / invalid_query / parse_error)
 *              - enabled if query.length >= 3 after debounce
 *              - placeholderData for smooth autocomplete
 *
 * @module features/Session/hooks/useGeocodeQuery
 *
 * @example
 *   const { data, isLoading, error } = useGeocodeQuery({
 *     query: 'Tour Eiffel',
 *     options: { language: getCurrentLanguage() },
 *   });
 */

// [ADDED] Hook useGeocodeQuery
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { GeocodeResult } from '@entities/GeocodeResult';
import { useDebounce } from '@hooks/useDebounce';
import type { SearchAddressOptions } from '@services/domain/geocode/IGeocodeService';
import { GeocodeError } from '@services/domain/geocode/IGeocodeService';
import { getContainer } from '@services/serviceContainer';

/**
 * Input parameters for the useGeocodeQuery hook.
 *
 * @param query - Raw search text (will be trimmed and debounced)
 * @param options - Search options (without signal, handled by TanStack Query)
 * @param debounceMs - Debounce delay in ms (default 400ms)
 * @param minLength - Minimum length after debounce (default 3)
 */
export interface UseGeocodeQueryInput {
  /** Raw search text */
  query: string;
  /** Search options (without signal) */
  options?: Omit<SearchAddressOptions, 'signal'>;
  /** Debounce delay in ms (default 400ms) */
  debounceMs?: number;
  /** Minimum length after debounce to trigger the request (default 3) */
  minLength?: number;
}

/**
 * TanStack Query hook for address search via Nominatim.
 *
 * @param input - Search parameters
 * @returns TanStack Query result
 */
export const useGeocodeQuery = (
  input: UseGeocodeQueryInput,
): UseQueryResult<GeocodeResult[], GeocodeError> => {
  const { query, options, debounceMs = 400, minLength = 3 } = input;
  const debouncedQuery = useDebounce(query.trim(), debounceMs);

  return useQuery<GeocodeResult[], GeocodeError>({
    queryKey: ['geocode', debouncedQuery, options],
    queryFn: async ({ signal }) => {
      const { searchAddressUseCase } = getContainer();
      return searchAddressUseCase.execute({
        query: debouncedQuery,
        options: { ...options, signal },
      });
    },
    enabled: debouncedQuery.length >= minLength,
    staleTime: 60_000,
    retry: (failureCount, error) => {
      // [ADDED] No retry for these cases
      if (error instanceof GeocodeError) {
        if (error.code === 'rate_limited') return false;
        if (error.code === 'invalid_query') return false;
        if (error.code === 'parse_error') return false;
      }
      return failureCount < 2;
    },
    placeholderData: (previousData) => previousData,
  });
};
