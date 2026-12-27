// The version of a map, read from its BSP name (titantf/titan#424), and the
// versions of one map side by side with the one on our servers first (#1988).
// Zod-free, like ./maps-list.

/** Where a kind of version stands: a beta before a release candidate. */
const STAGE: Readonly<Record<string, number>> = {
	a: 0,
	ab: 0,
	alpha: 0,
	b: 1,
	beta: 1,
	final: 4,
	fix: 5,
	fixed: 5,
	pb: 1,
	r: 3,
	rc: 2,
	release: 3,
	s: 3,
	v: 3,
	ver: 3,
	x: 3,
};
const RELEASE = 3;
const FIX = 5;

/** A whole word that is a version: "rc7", "b4a", "a1.2", "rc2fix", "final". */
const VERSION_WORD_RE =
	/^(?:(?:alpha|beta|release|final|fixed|fix|ver|rc|ab|pb|[abvrsx](?=\d))\d*(?:[.-]\d+)?(?:[a-z](?=$|fix))?)+$/;
/** The versions in such a word: "rc2fix" is rc 2, then a fix. */
const VERSION_PART_RE =
	/(alpha|beta|release|final|fixed|fix|ver|rc|ab|pb|[abvrsx](?=\d))(\d*)(?:[.-](\d+))?([a-z](?=$|fix))?/g;
/** What may follow a version: "rc1_2", "b3_a", "v2_navfix". */
const FOLLOW_RE = /^(?:\d{1,2}|[a-z]|[a-z]+fix(?:ed)?\d*)$/;
/** "vfinal", "navfix": the letters before the word that counts. */
const LEAD_RE = /^(?:v(?=final)|(?:jug|nav|rs)(?=fix))/;
const END_DIGITS_RE = /\d+$/;
/**
 * Machine Attacks names have the episode, a 3, then the version, and the first
 * versions are a bare number: "mvm_ma_ep1_3_1" came before "mvm_ma_ep1_3_v4".
 */
const EPISODE_VERSION_RE = /_ep\d+[a-z]?\d*_\d+_\d{1,2}$/;

const plainWord = (word: string): string => word.replace(LEAD_RE, "");
const isVersionWord = (word: string): boolean =>
	VERSION_WORD_RE.test(plainWord(word));

export interface MapNameParts {
	/** The name without its version, lower case: "mvm_swirl". */
	base: string;
	/** "rc7"; "" when the name has none. */
	version: string;
}

/**
 * A BSP name as map and version: "mvm_swirl_rc7" is "mvm_swirl" and "rc7".
 * Only the end of a name is a version, and never its first word.
 */
export function splitMapVersion(name: string): MapNameParts {
	const whole = name.trim().toLowerCase();
	const words = whole.split("_");
	let start = words.length;
	for (let at = words.length - 1; at > 0; at -= 1) {
		const word = words[at] ?? "";
		if (isVersionWord(word)) {
			start = at;
		} else if (!FOLLOW_RE.test(word)) {
			break;
		}
	}
	if (EPISODE_VERSION_RE.test(whole)) {
		start = words.length - 1;
	}
	return {
		base: words.slice(0, start).join("_"),
		version: words.slice(start).join("_"),
	};
}

/** Kind of version, its number, the number after a dot, its letter. */
type Step = readonly [number, number, number, string];

/** A name without a version is a release: after rc9, before v2. */
const NO_VERSION: Step = [RELEASE, 0, 0, ""];

function stepsOf(version: string): Step[] {
	return version
		.split("_")
		.filter(Boolean)
		.flatMap((word, at): Step[] => {
			if (!isVersionWord(word)) {
				const number = Number(END_DIGITS_RE.exec(word)?.[0] ?? 0);
				// A bare number that is the whole version is a release: 1 before v4.
				return [
					[
						at === 0 ? RELEASE : FIX,
						number,
						0,
						word.replace(END_DIGITS_RE, ""),
					],
				];
			}
			return [...plainWord(word).matchAll(VERSION_PART_RE)].map(
				([, kind = "", number, sub, letter = ""]): Step => [
					STAGE[kind] ?? RELEASE,
					Number(number || 0),
					Number(sub || 0),
					letter,
				]
			);
		});
}

function compareSteps(a: Step, b: Step): number {
	return (
		a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3].localeCompare(b[3], "en")
	);
}

/** Below 0 when version `a` is older than `b` ("rc1" and "rc7"). */
export function compareMapVersions(a: string, b: string): number {
	const [left, right] = [stepsOf(a), stepsOf(b)];
	const length = Math.max(left.length, right.length);
	for (let at = 0; at < length; at += 1) {
		const order = compareSteps(left[at] ?? NO_VERSION, right[at] ?? NO_VERSION);
		if (order !== 0) {
			return order;
		}
	}
	return 0;
}

/**
 * - `current`: the version our servers play; when none has the map, the
 *   newest one.
 * - `old`: older than the current one.
 * - `newer`: newer than the one our servers play.
 */
export const MAP_VERSION_STATES = ["current", "newer", "old"] as const;
export type MapVersionState = (typeof MAP_VERSION_STATES)[number];

/** One version of a map, with whatever the caller knows of it. */
export interface MapVersionOf<T> {
	map: T;
	state: MapVersionState;
	version: string;
}

interface OnServers {
	name: string;
	rotationServers: number;
	serversNow: number;
}

/** The versions of one map, newest first, with the current one before them. */
function familyOf<T extends OnServers>(
	maps: readonly { map: T; version: string }[]
): MapVersionOf<T>[] {
	const newestFirst = maps.toSorted(
		(a, b) =>
			compareMapVersions(b.version, a.version) ||
			a.map.name.localeCompare(b.map.name, "en")
	);
	const current =
		newestFirst.find(({ map }) => map.rotationServers > 0) ??
		newestFirst.find(({ map }) => map.serversNow > 0) ??
		newestFirst[0];
	const currentAt = current ? newestFirst.indexOf(current) : 0;
	const states = newestFirst.map((row, at): MapVersionOf<T> => {
		if (at === currentAt) {
			return { ...row, state: "current" };
		}
		return { ...row, state: at < currentAt ? "newer" : "old" };
	});
	return [
		...states.filter(({ state }) => state === "current"),
		...states.filter(({ state }) => state !== "current"),
	];
}

/**
 * The maps by name without version, each with its versions: the current one
 * first, then the others, newest first. Families keep the order of `maps`.
 */
export function groupMapVersions<T extends OnServers>(
	maps: readonly T[]
): MapVersionOf<T>[][] {
	const families = new Map<string, { map: T; version: string }[]>();
	for (const map of maps) {
		const { base, version } = splitMapVersion(map.name);
		const family = families.get(base) ?? [];
		family.push({ map, version });
		families.set(base, family);
	}
	return [...families.values()].map(familyOf);
}
