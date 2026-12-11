// KeyValues load semantics: platform [conditions] are decided while reading,
// and #base files are merged under the file that names them. The file's own
// keys win, then each #base in the order listed (the first listed wins), the
// same as tier1 KeyValues::RecursiveMergeKeyValues.

import type { KvPair } from "./model";
import { isBlock, sameKey } from "./model";

/** The platform tags a PC client sees; everything else is false. */
export type Platform = "windows" | "linux" | "mac";

const PLATFORM_TAGS: Record<Platform, readonly string[]> = {
	linux: ["$WIN32", "$LINUX", "$POSIX"],
	mac: ["$WIN32", "$OSX", "$POSIX"],
	windows: ["$WIN32", "$WINDOWS"],
};

function termHolds(term: string, tags: readonly string[]): boolean {
	const trimmed = term.trim();
	const negated = trimmed.startsWith("!");
	const name = (negated ? trimmed.slice(1) : trimmed).trim().toUpperCase();
	return tags.includes(name) !== negated;
}

/** Evaluates "$WIN32", "!$X360", "$WIN32 && !$POSIX" or "$OSX || $LINUX". */
export function conditionHolds(condition: string, platform: Platform): boolean {
	const tags = PLATFORM_TAGS[platform];
	return condition
		.split("||")
		.some((any) => any.split("&&").every((term) => termHolds(term, tags)));
}

/** Drops pairs whose condition fails and strips the ones that pass. */
export function applyConditions(
	pairs: readonly KvPair[],
	platform: Platform
): KvPair[] {
	const out: KvPair[] = [];
	for (const pair of pairs) {
		if (pair.condition && !conditionHolds(pair.condition, platform)) {
			continue;
		}
		out.push({
			key: pair.key,
			value: isBlock(pair) ? applyConditions(pair.value, platform) : pair.value,
		});
	}
	return out;
}

function copyPair(pair: KvPair): KvPair {
	return {
		key: pair.key,
		value: isBlock(pair) ? pair.value.map(copyPair) : pair.value,
	};
}

/**
 * Merges base pairs under target pairs, in place: a key the target lacks is
 * appended, a block both have is merged recursively, a leaf keeps the
 * target's value. Names compare without case, like KeyValues symbols.
 */
export function mergeUnder(target: KvPair[], base: readonly KvPair[]): void {
	for (const baseChild of base) {
		const match = target.find((child) => sameKey(child.key, baseChild.key));
		if (!match) {
			target.push(copyPair(baseChild));
			continue;
		}
		if (isBlock(match) && isBlock(baseChild)) {
			mergeUnder(match.value, baseChild.value);
		}
	}
}
