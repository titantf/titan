// What the console box offers for one argument of a command
// (titantf/titan#1477), read from how the argument is written in its help:
// `<map>`, `<target>`, `[red/blue]`. Pure, so it is tested without a browser.
import type {
	RconCatalog,
	RconContext,
	RconEntry,
} from "@hype/contracts/staff-rcon";

/** One value for an argument, before it is matched with what is typed. */
export interface ArgValue {
	/** What goes in the line. */
	insert: string;
	/** What the row shows; the search reads it too. */
	label: string;
	note: string;
	tag?: string;
}

const PLACEHOLDER_RE = /<[^<>]+>|\[[^[\]]+\]/g;
const MAP_RE = /^map\d*$/;
const PLAYER_RE = /^(?:target|player|client)$|#userid/;
const CLASS_RE = /^class$/;
const STEAM_ID_RE = /^steam ?id$/;
const TAKES_STEAM_ID_RE = /steam id/i;
const CHOICE_SPLIT_RE = /[/|]/;
const RANGE_RE = /(?:^|\s)(\d{1,2})-(\d{1,2})$/;
const NUMBERED_RE = /^(\d+)\s+(.+)$/;
/** Longer ranges are quicker to type than to pick from a list. */
const RANGE_MAX = 16;

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];

const GROUPS: [string, string][] = [
	["@all", "Everyone on the server"],
	["@red", "The RED team"],
	["@blue", "The BLU team"],
	["@alive", "Players who are alive"],
	["@dead", "Players who are dead"],
	["@humans", "Real players, no bots"],
	["@bots", "Bots only"],
];

/** The arguments of a command as its help writes them, in order. */
export const placeholdersOf = (args: string): string[] =>
	args.match(PLACEHOLDER_RE) ?? [];

const plain = (insert: string, note = ""): ArgValue => ({
	insert,
	label: insert,
	note,
});

/** A name in quotes, or null when the console could not read it back. */
const quoted = (name: string): string | null =>
	name && !name.includes('"') ? `"${name}"` : null;

/**
 * Everyone on the server. A Steam id is right even when two names are alike,
 * and stays right when a player changes their name.
 */
function targets(context: RconContext): ArgValue[] {
	return [
		...context.players.flatMap((player) => {
			const insert = player.steam3
				? `"#${player.steam3}"`
				: quoted(player.name);
			return insert
				? [{ insert, label: player.name || player.steam3, note: player.steam3 }]
				: [];
		}),
		...GROUPS.map(([group, note]) => plain(group, note)),
	];
}

const steamIds = (context: RconContext): ArgValue[] =>
	context.players
		.filter((player) => player.steam3)
		.map((player) => ({
			insert: `"${player.steam3}"`,
			label: player.name || player.steam3,
			note: player.steam3,
		}));

const names = (context: RconContext): ArgValue[] =>
	context.players.flatMap((player) => {
		const insert = quoted(player.name);
		return insert ? [{ insert, label: player.name, note: player.steam3 }] : [];
	});

/** The values of a setting, its default first. */
export function settingValues(entry: RconEntry): ArgValue[] {
	const start = entry.defaultValue ?? "";
	const isSwitch = entry.values.join() === "0,1";
	const noteOf = (value: string) => {
		if (!isSwitch) {
			return "";
		}
		return value === "1" ? "On" : "Off";
	};
	return [...new Set([start, ...entry.values])]
		.filter((value) => !value.includes('"'))
		.map((value) => ({
			insert: value === "" || value.includes(" ") ? `"${value}"` : value,
			label: value || '""',
			note: value === "" ? "Empty" : noteOf(value),
			tag: value === start ? "Default" : undefined,
		}));
}

/** `red/blue`, `2 spec|3 blu`, `tier 0-7`: the choices written in the help. */
function choices(inner: string): ArgValue[] {
	const range = RANGE_RE.exec(inner);
	if (range) {
		const from = Number(range[1]);
		const count = Number(range[2]) - from + 1;
		return count > 0 && count <= RANGE_MAX
			? Array.from({ length: count }, (_, at) => plain(String(from + at)))
			: [];
	}
	if (!CHOICE_SPLIT_RE.test(inner)) {
		return [];
	}
	return inner
		.split(CHOICE_SPLIT_RE)
		.map((part) => part.trim())
		.filter((part) => part && part !== "name" && part !== "…")
		.map((part) => {
			const numbered = NUMBERED_RE.exec(part);
			return numbered
				? plain(numbered[1] ?? "", numbered[2] ?? "")
				: plain(part);
		});
}

/**
 * The values for the argument at `index` of a command; empty when it is free
 * text. `before` holds the arguments already typed.
 */
export function argValues(
	entry: RconEntry,
	index: number,
	before: string[],
	catalog: RconCatalog,
	context: RconContext
): ArgValue[] {
	if (entry.defaultValue !== null) {
		return index === 0 ? settingValues(entry) : [];
	}
	const inner = (placeholdersOf(entry.args)[index] ?? "")
		.slice(1, -1)
		.toLowerCase();
	if (!inner) {
		return [];
	}
	if (MAP_RE.test(inner)) {
		return catalog.maps.map((map) => plain(map));
	}
	if (PLAYER_RE.test(inner)) {
		return targets(context);
	}
	if (inner === "name") {
		return names(context);
	}
	if (
		STEAM_ID_RE.test(inner) ||
		(inner === "userid" && TAKES_STEAM_ID_RE.test(entry.description))
	) {
		return steamIds(context);
	}
	if (CLASS_RE.test(inner)) {
		return CLASSES.map((name) => plain(name));
	}
	if (inner === "cvar") {
		return catalog.entries
			.filter((row) => row.defaultValue !== null && !row.missing)
			.map((row) => plain(row.name, row.description));
	}
	if (inner === "command") {
		return catalog.entries
			.filter((row) => row.defaultValue === null && !row.missing)
			.map((row) => plain(row.name, row.description));
	}
	if (inner === "value") {
		const setting = catalog.entries.find(
			(row) => row.defaultValue !== null && row.name === before.at(-1)
		);
		return setting ? settingValues(setting) : [];
	}
	return choices(inner);
}
