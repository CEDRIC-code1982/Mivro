/**
 * @file locales.poiCategories.test.ts
 * @description Sensor: every POI category has both labels in both catalogues — the singular
 * `poi:categoryName.<category>` that names one place (POICard, POIDetailSheet, map marker) and
 * the plural `poi:categories.<category>` of the filter chips (POIScreenHeader).
 *
 * The components build these keys at run time (`t(\`categoryName.${poi.category}\`)`), so neither
 * `locales.keys.test.ts` (static keys only) nor the component tests (local `t` mock) notice a
 * category added to `POICategorySchema` without its labels.
 *
 * @module i18n/locales.poiCategories.test
 */
import fs from 'fs';
import path from 'path';
import { POICategorySchema } from '@entities/POICategory';

const LOCALES_DIR = path.join(__dirname, 'locales');
const LANGUAGES = ['fr', 'en'] as const;
/** Singular label of one place, then plural label of the filter chips. */
const PREFIXES = ['categoryName', 'categories'] as const;

type Catalogue = Record<string, unknown>;

function loadPoiCatalogue(language: string): Catalogue {
  const raw: unknown = JSON.parse(
    fs.readFileSync(path.join(LOCALES_DIR, language, 'poi.json'), 'utf8'),
  );
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw))
    : {};
}

/** Returns `catalogue[group][category]`, or undefined when either level is missing. */
function lookup(catalogue: Catalogue, group: string, category: string): unknown {
  const node = catalogue[group];
  return node !== null && typeof node === 'object' && !Array.isArray(node)
    ? Object.fromEntries(Object.entries(node))[category]
    : undefined;
}

const cases = LANGUAGES.flatMap((language) =>
  PREFIXES.flatMap((prefix) =>
    POICategorySchema.options.map((category): [string, string, string] => [
      language,
      prefix,
      category,
    ]),
  ),
);

describe('i18n labels of the POI categories', () => {
  it.each(cases)('%s: poi:%s.%s is a non-empty string', (language, prefix, category) => {
    const value = lookup(loadPoiCatalogue(language), prefix, category);

    expect(typeof value).toBe('string');
    expect(String(value).trim()).not.toBe('');
  });
});
