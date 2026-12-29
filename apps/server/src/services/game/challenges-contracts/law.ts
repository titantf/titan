// Normalised law filters of definitions. `filter` is backfilled from the legacy
// module parameters by a one-off script (ARCHITECTURE.md §11.3); until a row is
// backfilled it is derived here from its legacy columns, so the plugin always
// receives a valid `LawFilter`. A rule that can't be read in full counts
// nothing and is logged once: read without its unknown part it would be wider
// than written and count on any map, mode or weapon (titantf/titan#776).
import {
	type LawFilter,
	LawFilterSchema,
	readLegacyLaw,
	UNREADABLE_FILTER,
} from "@hype/game-contract";

import { mapRuleNow } from "../../servers/map-pools/renames";
import { logGameError } from "../core/log";

export interface LawSource {
	filter?: unknown;
	gamemode?: string | null;
	map?: string | null;
	parameters?: string | null;
}

/** Rules already logged, so a snapshot per request doesn't repeat them. */
const reported = new Set<string>();
const REPORTED_MAX = 500;

function reportUnread(what: string, detail: unknown): void {
	if (reported.has(what) || reported.size >= REPORTED_MAX) {
		return;
	}
	reported.add(what);
	logGameError(`law rule can't be read, it counts nothing: ${what}`, detail);
}

type MapRules = NonNullable<NonNullable<LawFilter["maps"]>["any"]>;

const namesNow = (rules: MapRules): MapRules =>
	rules.map((rule) =>
		rule.match === "exact"
			? { ...rule, pattern: mapRuleNow(rule.pattern) }
			: rule
	);

/**
 * A rule on a mission renamed since (#1151) means its name now: the server has
 * no mission of the old name, so the contract never went up (#1747).
 */
function withMissionsNow(filter: LawFilter): LawFilter {
	const { any, none } = filter.maps ?? {};
	return filter.maps
		? {
				...filter,
				maps: {
					...filter.maps,
					...(any && { any: namesNow(any) }),
					...(none && { none: namesNow(none) }),
				},
			}
		: filter;
}

export const filterOf = (source: LawSource): LawFilter =>
	withMissionsNow(storedFilter(source));

/** Rules read before, by the definition they are of. */
const known = new WeakMap<LawSource, LawFilter>();

/**
 * `filterOf`, once per definition: the shared ones of ./definitions.ts are read
 * for every player (titantf/titan#4613). Nobody changes the filter it gives,
 * nor the rule of a definition after it was asked for.
 */
export function filterOnce(source: LawSource): LawFilter {
	let filter = known.get(source);
	if (!filter) {
		filter = filterOf(source);
		known.set(source, filter);
	}
	return filter;
}

function storedFilter(source: LawSource): LawFilter {
	if (source.filter !== null && source.filter !== undefined) {
		const parsed = LawFilterSchema.safeParse(source.filter);
		if (parsed.success) {
			return parsed.data;
		}
		reportUnread(`stored filter ${JSON.stringify(source.filter)}`, {
			issues: parsed.error.issues.slice(0, 3).map((i) => i.message),
		});
		return UNREADABLE_FILTER;
	}
	const read = readLegacyLaw(
		source.parameters ?? "",
		source.map ?? "",
		source.gamemode ?? ""
	);
	if (!read.ok) {
		reportUnread(
			`legacy "${source.parameters ?? ""}" map "${source.map ?? ""}" mode "${source.gamemode ?? ""}"`,
			{ unread: read.unread }
		);
	}
	return read.filter;
}
