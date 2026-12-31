// The limits of a Titan Law rule in short words: where it counts (maps, game
// modes), how many players it needs, and the streak and timer rules that
// decide which events count at all.
import type { Compare, LawFilter, LawMapRule } from "./contracts-hub";
import { namedModes } from "./law-fit";
import { mapName, nameWord } from "./map-names";

const MAP_KINDS: Record<string, string> = {
	arena_: "Arena maps",
	cp_: "Control Point maps",
	ctf_: "Capture the Flag maps",
	dr_: "Deathrun maps",
	koth_: "King of the Hill maps",
	mvm_: "Mann vs. Machine maps",
	mvm_ma_ep: "Machine Attacks maps",
	pd_: "Player Destruction maps",
	pl_: "Payload maps",
	plr_: "Payload Race maps",
	tfdb_: "Dodgeball maps",
	vsh_: "VS Saxton Hale maps",
};

/**
 * What the Christmas and winter maps of our servers have in their names. The
 * game reads at most eight map rules per task.
 */
export const WINTER_MAPS: readonly string[] = [
	"snow",
	"winter",
	"frost",
	"cold",
	"xmas",
	"arctic",
	"chill",
	"krampus",
];

const EPISODE = /^mvm_ma_ep(\d+(?:b\d?)?)_?$/;
const MAPS_WORD = /\bmaps\b/;
const SPACES = /\s+/;

/**
 * A map filter as players say it: "Payload maps", "Machine Attacks Episode
 * 10B", "Orange maps" for a bare word, "Ghost Town" for a map's own name.
 */
export function mapLabel(pattern: string): string {
	const text = pattern.toLowerCase();
	const kind = MAP_KINDS[text];
	if (kind) {
		return kind;
	}
	const episode = EPISODE.exec(text)?.[1];
	if (episode) {
		return `Machine Attacks Episode ${episode.toUpperCase()}`;
	}
	const name = mapName(pattern);
	return text.includes("_") ? name : `${name} maps`;
}

/** A map file inside a text: "pl_badwater", "mvm_ma_ep10b_". */
const MAP_FILE =
	/(?<![\w./-])(?:arena|cp|ctf|koth|mvm|pl|plr|vsh)_[a-z0-9][\w-]*/gi;

/** A stored text with its map files in players' words. */
export const plainMaps = (text: string): string =>
	text.replace(MAP_FILE, (file) => mapLabel(file));

const WINTER_LABELS = WINTER_MAPS.map(mapLabel);

/** The labels of a rule's maps, with the winter ones said as one kind. */
export const mapKinds = (labels: readonly string[]): readonly string[] =>
	WINTER_LABELS.every((label) => labels.includes(label))
		? [
				"Christmas and winter maps",
				...labels.filter((label) => !WINTER_LABELS.includes(label)),
			]
		: labels;

/** Labels that name a kind of map read on their own; a name needs "On". */
export const mapsNote = (maps: readonly string[]): string => {
	const labels = mapKinds(maps);
	const words = labels.join(" or ");
	return MAPS_WORD.test(labels[0] ?? "") ? words : `On ${words}`;
};

/** One map rule, with its wave: "Badwater", "Arena maps", "Decoy, wave 2". */
export function mapWords(rule: LawMapRule): string {
	const wave = rule.wave === undefined ? "" : `, wave ${rule.wave}`;
	const words = rule.match === "exact" ? mapName : mapLabel;
	return words(rule.pattern) + wave;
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

const MODE_WORDS: Record<string, string> = {
	dm: "DM",
	mge: "MGE",
	mvm: "MvM",
	tf2: "TF2",
	vip: "VIP",
	vs: "VS",
	x10: "x10",
	x1000: "x1000",
};

/** A game mode as players write it, without its `*` marks: "Slender Fortress". */
export const modeLabel = (mode: string): string =>
	mode
		.replaceAll("*", "")
		.trim()
		.split(SPACES)
		.map((word, i) => MODE_WORDS[word.toLowerCase()] ?? nameWord(word, i === 0))
		.join(" ");
const or = (items: string[]) => items.join(" or ");

function placeNotes(filter: LawFilter): string[] {
	const notes: string[] = [];
	const maps = filter.maps?.any ?? [];
	if (maps.length > 0) {
		notes.push(mapsNote(maps.map(mapWords)));
	}
	if (filter.maps?.none?.length) {
		notes.push(`Not on ${or(filter.maps.none.map(mapWords))}`);
	}
	const modes = namedModes(filter.gamemodes?.any);
	if (modes.length > 0) {
		notes.push(`Mode: ${or(modes.map(modeLabel))}`);
	}
	if (filter.gamemodes?.none?.length) {
		notes.push(`Not in ${or(filter.gamemodes.none.map(modeLabel))}`);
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

/** The limits on the other player: distance, conditions, model, size, name. */
function targetNotes(target: LawFilter["target"]): string[] {
	const notes: string[] = [];
	if (target?.distance) {
		notes.push(
			`${OPS[target.distance.op]} ${target.distance.value} units from the target`
		);
	}
	for (const id of target?.conditions?.all ?? []) {
		notes.push(`Target is ${CONDITIONS[id] ?? `in condition ${id}`}`);
	}
	if (target?.model) {
		const { match, value } = target.model;
		notes.push(
			match === "exact"
				? `Target model is "${value}"`
				: `Target model has "${value}"`
		);
	}
	if (target?.modelScale) {
		const { op, value } = target.modelScale;
		notes.push(`Target is ${OPS[op].toLowerCase()} ${value}x normal size`);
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
	return [...notes, ...targetNotes(target)];
}

/** Every limit of the filter that the objective sentence does not carry. */
export function ruleNotes(filter: LawFilter | null): string[] {
	return filter
		? [...placeNotes(filter), ...gateNotes(filter), ...playerNotes(filter)]
		: [];
}
