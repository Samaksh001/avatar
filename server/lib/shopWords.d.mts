// Types for shopWords.mjs, which the phone's product search runs too.
export const SHOP_WORDS: ReadonlyMap<string, string>;
export const RETIRED_NAME: RegExp;
export const WATER_HEATER: RegExp;
export function containsTest(query: string): (lowerName: string) => boolean;
