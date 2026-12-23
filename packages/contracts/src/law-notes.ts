// The limits of a Titan Law rule in short words: where it counts (maps, game
// modes), how many players it needs, and the streak and timer rules that
// decide which events count at all.
import type { Compare, LawFilter, LawMapRule } from "./contracts-hub";

const MAP_KINDS: Record<string, string> = {
	arena_: "Arena maps",
	cp_: "Control Point maps",
	ctf_: "Capture the Flag maps",
	koth_: "King of the Hill maps",
	mvm_: "Mann vs. Machine maps",
	pl_: "Payload maps",
	plr_: "Payload Race maps",
};

/** A map filter in short words: "Payload maps", or the name as written. */
export const mapLabel = (pattern: string): string =>
	MAP_KINDS[pattern.toLowerCase()] ?? pattern;

function mapWords(rule: LawMapRule): string {
	const wave = rule.wave === undefined ? "" : `, wave ${rule.wave}`;
	if (rule.match === "exact") {
		return rule.pattern + wave;
	}
	const kind = MAP_KINDS[rule.pattern.toLowerCase()];
	return (kind ?? `maps with "${rule.pattern}" in the name`) + wave;
}

const CONDITIONS: Record<number, string> = {
	3: "disguised",
	4: "cloaked",
	5: "ÜberCharged",
	11: "crit boosted",
	22: "on fire",
	81: "blast jumping",
};
const KILL_TYPES: Record<number, string> = { 1: "headshot", 2: "backstab" };

const COUNT_LABELS: Record<string, string> = {
	blue: "players on BLU",
	blueAlive: "players alive on BLU",
	enemyTeam: "players on the enemy team",
	enemyTeamAlive: "enemies alive",
	red: "players on RED",
	redAlive: "players alive on RED",
	team: "players on your team",
	teamAlive: "teammates alive",
	total: "players on the server",
	totalAlive: "players alive",
};
const OPS: Record<Compare["op"], string> = {
	eq: "Exactly",
	gte: "At least",
	lte: "At most",
};

const PLACEMENT: Record<NonNullable<LawFilter["placement"]>["scope"], string> =
	{
		all: "",
		my: " on your team",
		other: " on the enemy team",
	};
const TEAMS: Record<string, string> = {
	blue: "BLU",
	red: "RED",
	spectator: "Spectator",
};

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A game mode as the rules name it, capitalised ("Payload"). */
export const modeLabel = upperFirst;
const or = (items: string[]) => items.join(" or ");

function placeNotes(filter: LawFilter): string[] {
	const notes: string[] = [];
	const maps = filter.maps?.any ?? [];
	if (maps.length > 0) {
		const words = or(maps.map(mapWords));
		// "On cp_dustbowl": a map name keeps its case.
		notes.push(maps[0]?.match === "exact" ? `On ${words}` : upperFirst(words));
	}
	if (filter.maps?.none?.length) {
		notes.push(`Not on ${or(filter.maps.none.map(mapWords))}`);
	}
	if (filter.gamemodes?.any?.length) {
		notes.push(`Mode: ${or(filter.gamemodes.any.map(upperFirst))}`);
	}
	if (filter.gamemodes?.none?.length) {
		notes.push(`Not in ${or(filter.gamemodes.none.map(upperFirst))}`);
	}
	for (const [key, cmp] of Object.entries(filter.counts ?? {})) {
		notes.push(`${OPS[cmp.op]} ${cmp.value} ${COUNT_LABELS[key] ?? key}`);
	}
	if (filter.placement) {
		const { alive, scope } = filter.placement;
		const who = alive === 1 ? "player" : "players";
		notes.push(`Exactly ${alive} ${who} alive${PLACEMENT[scope]}`);
	}
	return notes;
}

/**
 * A streak or timer rule counts one point for the event that goes PAST the
 * number (`lawStateAccept`): `onelife;3` counts every 4th in one life.
 */
function gateNotes(filter: LawFilter): string[] {
	const notes: string[] = [];
	if (filter.streak) {
		const span = filter.streak.kind === "onelife" ? "one life" : "one round";
		notes.push(`Counts once for every ${filter.streak.max + 1} in ${span}`);
	}
	if (filter.timer) {
		notes.push(
			`Counts once for every ${filter.timer.count + 1} within ${filter.timer.seconds} s`
		);
	}
	if (filter.startTimer) {
		notes.push(
			`Once a round: ${filter.startTimer.count + 1} in the first ${filter.startTimer.seconds} s`
		);
	}
	if (filter.maxDuration) {
		const seconds = filter.maxDuration;
		const span = seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
		notes.push(`Within ${span} of the first wave starting`);
	}
	return notes;
}

function playerNotes(filter: LawFilter): string[] {
	const notes: string[] = [];
	const { self, target } = filter;
	if (self?.state === "dead") {
		notes.push("While you are dead");
	}
	if (self?.teams?.length) {
		notes.push(`Playing on ${or(self.teams.map((t) => TEAMS[t] ?? t))}`);
	}
	for (const id of self?.conditions?.all ?? []) {
		notes.push(`While ${CONDITIONS[id] ?? `in condition ${id}`}`);
	}
	for (const id of self?.conditions?.none ?? []) {
		notes.push(`While not ${CONDITIONS[id] ?? `in condition ${id}`}`);
	}
	if (filter.crit) {
		notes.push("Critical hits only");
	}
	if (filter.killTypes?.any?.length) {
		notes.push(
			`Kill type: ${or(filter.killTypes.any.map((id) => KILL_TYPES[id] ?? `type ${id}`))}`
		);
	}
	if (target?.distance) {
		notes.push(
			`${OPS[target.distance.op]} ${target.distance.value} units from the target`
		);
	}
	for (const id of target?.conditions?.all ?? []) {
		notes.push(`Target is ${CONDITIONS[id] ?? `in condition ${id}`}`);
	}
	if (target?.name) {
		const { match, value } = target.name;
		notes.push(
			match === "exact"
				? `Target named "${value}"`
				: `Target name has "${value}"`
		);
	}
	return notes;
}

/** Every limit of the filter that the objective sentence does not carry. */
export function ruleNotes(filter: LawFilter | null): string[] {
	return filter
		? [...placeNotes(filter), ...gateNotes(filter), ...playerNotes(filter)]
		: [];
}
