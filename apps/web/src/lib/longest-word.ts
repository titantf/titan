const SPACES = /\s+/;

/** Letters in the longest word of a name, so a title can shrink to fit it whole. */
export const longestWord = (name: string): number =>
	Math.max(1, ...name.split(SPACES).map((word) => word.length));
