// What a session signed in from the game (scope `game-motd`) may call (#1561).
// In game counts as signed in: every page loads with the player's own data and
// everyday actions work. Account, security, payment, trade, gift and selling
// routes need the normal Steam sign-in, and staff routes are never in here.
//
// Every player route is in exactly one of the lists below, written like the
// router writes it ("GET /api/guilds/:tag"). ./decision.test.ts walks the whole
// app and fails for a player route without an entry, so a new route has to
// choose. Until it does, a route is refused in game: no entry means no.
import { READS_ALLOWED, READS_NEED_STEAM, STAFF_READS } from "./reads";
import { WRITES_NEED_STEAM, WRITES_UNDECIDED } from "./refused-writes";
import { WRITES_ALLOWED } from "./writes";

/**
 * - `allow`: works in game;
 * - `steam`: decided, needs the normal Steam sign-in;
 * - `undecided`: refused until somebody decides.
 */
export type InGameDecision = "allow" | "steam" | "undecided";

/** Every entry with its decision, in list order. */
export const IN_GAME_DECISIONS: readonly (readonly [
	entry: string,
	decision: InGameDecision,
])[] = [
	...[...READS_ALLOWED, ...WRITES_ALLOWED].map(
		(entry) => [entry, "allow"] as const
	),
	...[...READS_NEED_STEAM, ...WRITES_NEED_STEAM].map(
		(entry) => [entry, "steam"] as const
	),
	...WRITES_UNDECIDED.map((entry) => [entry, "undecided"] as const),
];

interface Rule {
	decision: InGameDecision;
	/** Path segments; null for a parameter, which matches any one segment. */
	segments: (string | null)[];
}

const segmentsOf = (path: string): string[] => path.split("/").slice(1);

/** Rules by method and number of segments, so a request compares with few. */
const RULES = new Map<string, Rule[]>();
for (const [entry, decision] of [
	...IN_GAME_DECISIONS,
	...STAFF_READS.map((staff) => [staff, "steam"] as const),
]) {
	const [method = "", path = ""] = entry.split(" ");
	const segments = segmentsOf(path).map((s) => (s.startsWith(":") ? null : s));
	const key = `${method} ${segments.length}`;
	const rules = RULES.get(key) ?? [];
	rules.push({ decision, segments });
	RULES.set(key, rules);
}

const matches = (rule: Rule, path: string[]): boolean =>
	rule.segments.every((want, i) =>
		want === null ? path[i] !== "" : want === path[i]
	);

/**
 * The decision for a request, or null when no entry matches (refused). When
 * several entries match ("/trades/url" and "/trades/:id"), one that refuses
 * wins, whatever the order the router tries them in.
 */
export function inGameDecision(
	method: string,
	path: string
): InGameDecision | null {
	const segments = segmentsOf(path);
	const found = (RULES.get(`${method} ${segments.length}`) ?? []).filter(
		(rule) => matches(rule, segments)
	);
	const refused = found.find((rule) => rule.decision !== "allow");
	return (refused ?? found[0])?.decision ?? null;
}
