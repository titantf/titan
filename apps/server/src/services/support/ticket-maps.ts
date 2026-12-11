// Which map a ticket is about, read from its subject. One pattern serves the
// JS parser (list rows), the Mongo map facet and grouping ($regexFind) and the
// map filter, so they always agree.
//
// Subjects that name a map:
// - in-game `!report` (services/game/players-chat/social.ts, legacy report.sp):
//   "Map Bug (mvm_decoy Wave 7 @ 139.99.124.46:27040)", "Map Bug (dm_cloudcity @ 1.2.3.4:27015)";
// - legacy maps.php map requests: the bare map name, e.g. "pl_upward".
import { UNKNOWN_MAP } from "@hype/contracts/support-queues";
import { escapeRegex } from "@hype/db/lib/text";

/** A map name inside an in-game subject: no spaces, brackets or "@". */
const MAP_TOKEN = String.raw`[^\s()@]+`;
/** A bare subject counts as a map name only in TF2's `<mode>_<name>` shape. */
const BARE_MAP = /^[A-Za-z0-9]+_[A-Za-z0-9_.-]*$/u;

const inGame = (map: string) =>
	String.raw`[^(]+\((${map})(?: Wave \d+)? @ [^)]*\)`;

/** Capture 1: in-game map, capture 2: bare map name. */
export const MAP_SUBJECT = new RegExp(
	`^(?:${inGame(MAP_TOKEN)}|(${BARE_MAP.source.slice(1, -1)}))$`,
	"u"
);

/** Map named by a ticket subject (lower case), `null` when it names none. */
export function parseTicketMap(subject: string): string | null {
	const match = MAP_SUBJECT.exec(subject);
	const map = match?.[1] ?? match?.[2];
	return map ? map.toLowerCase() : null;
}

/** Facet / section key of a subject: the map, or UNKNOWN_MAP. */
export const ticketMapKey = (subject: string): string =>
	parseTicketMap(subject) ?? UNKNOWN_MAP;

/**
 * Mongo filter on `subject` for the tickets `parseTicketMap` assigns to `map`
 * (case-insensitive), or to no map for UNKNOWN_MAP.
 */
export function mapSubjectFilter(map: string): Record<string, unknown> {
	if (map === UNKNOWN_MAP) {
		return { subject: { $not: MAP_SUBJECT } };
	}
	const name = escapeRegex(map);
	const bare = BARE_MAP.test(map) ? `|${name}` : "";
	return { subject: new RegExp(`^(?:${inGame(name)}${bare})$`, "iu") };
}

/** Aggregation expression: the ticket's map key (same rule as `ticketMapKey`). */
export const mapKeyExpression = {
	$let: {
		in: {
			$toLower: {
				$ifNull: [
					{ $arrayElemAt: ["$$found.captures", 0] },
					{
						$ifNull: [{ $arrayElemAt: ["$$found.captures", 1] }, UNKNOWN_MAP],
					},
				],
			},
		},
		vars: {
			found: { $regexFind: { input: "$subject", regex: MAP_SUBJECT } },
		},
	},
} as const;
