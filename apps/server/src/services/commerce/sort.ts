/**
 * Sort spec with an explicit key order. Object literals get their keys
 * alphabetised by the formatter, but MongoDB sort key order is significant.
 */
export const sortBy = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);
