/**
 * The Play lobby's playlists (titantf/titan#994): the servers grouped into
 * what a player picks ("x1000", "MvM x1000", "Machine Attacks"), each with
 * its key art, a one-line description, the live count, its tags, the map on
 * now and next, and the server PLAY joins (`bestRow`: room, people, your
 * ping). Pure, bun-tested in playlist-model.test.ts.
 */
import { bestRow, type Row } from "../browser-model";
import { coverOf, MODES, type Mode, type ModeKey } from "../modes";
import { prettyMap } from "../rotation-model";
import { isOnline } from "../server-status";

/** A tag on a playlist tile, each from live data. */
export type PlaylistTag =
	/** Today's daily raid runs on it ("2X gems and XP"). */
	| { kind: "raid"; label: string }
	/** An awake legend spawns on its robot maps (titan-legends.sp: mvm_). */
	| { kind: "legend"; label: string }
	/** One of its servers is filling up: +50% XP while it seeds. */
	| { kind: "seeding"; label: string };

export interface Playlist {
	/** The server PLAY joins, null while none has room. */
	best: Row | null;
	/** Key art: the busiest server's map picture, else the mode's cover. */
	cover: string;
	/** Stable id for the pick ("machine-attacks", "mvm-x1000"). */
	key: string;
	/** The server the stage and "now / next" describe: best, else busiest. */
	lead: Row;
	/** One line on what you play. */
	line: string;
	mode: Mode;
	name: string;
	/** Its next map when the server has named one, display name. */
	next: string | null;
	/** The map on now on `lead`, display name. */
	now: string | null;
	/** People in game on them (bots left out). */
	players: number;
	/** Its servers that are up, in no particular order. */
	rows: Row[];
	servers: number;
	tags: PlaylistTag[];
}

const MULTIPLIER = /\bx(10|100|1000)\b/i;
const COPY_NUMBER = /\s*#\d+$/u;
const REGION_TAG = /^\[[^\]]+\]\s*/u;

/** One line per mode, in titan's words (docs: servers, events). */
const LINES: Record<ModeKey, string> = {
	chill: "Trade and hang out. No rounds to win.",
	classic: "Stock TF2 rules on control point, flag and arena maps.",
	deathrun: "Run the course while one player springs the traps.",
	dodgeball: "Airblast the homing rocket back. Last one standing wins.",
	freak: "Everyone against one boss with a huge health pool.",
	idle: "Leave the game open. No damage, no rounds, nobody is kicked.",
	jailbreak: "Guards give the orders. Prisoners plan the escape.",
	koth: "Take the one control point and hold it until your clock runs out.",
	machineattacks:
		"Titan's Mann vs. Machine campaign: story missions, bosses and the Legends.",
	mvm: "Team up against waves of robots and spend your credits on upgrades.",
	payload: "Push the cart to the end, or stop it before it gets there.",
	slender: "Find the pages in the dark before it finds you.",
	zombie: "Survive the horde, or join it when you fall.",
};

/** The one-line description of a playlist. */
export function playlistLine(mode: Mode, name: string): string {
	const times = MULTIPLIER.exec(name)?.[1];
	if (times && (mode.key === "mvm" || mode.key === "machineattacks")) {
		return `Mann vs. Machine with every weapon stat times ${times}. Up to 10 mercs against the robots.`;
	}
	if (times) {
		return `Every weapon stat times ${times}, on rotating community maps.`;
	}
	return LINES[mode.key];
}

/**
 * The playlist a server belongs to: Machine Attacks by its mode (its servers
 * have no name of their own), else the server's own name without its region
 * tag or copy number ("[HK] MvM x1000 #2" → "MvM x1000"), else its mode.
 */
export function playlistName(row: Row): string {
	if (row.mode.key === "machineattacks") {
		return row.mode.label;
	}
	const own = (row.server.state?.hostname ?? "")
		.replace(REGION_TAG, "")
		.replace(COPY_NUMBER, "")
		.trim();
	return own || row.mode.label;
}

export const playlistKey = (name: string): string =>
	name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

/**
 * The mode a playlist is: the one it is named after ("Machine Attacks" on a
 * server that is between missions reads as plain MvM), else its lead's.
 */
const playlistMode = (name: string, lead: Row): Mode =>
	MODES.find((mode) => playlistKey(mode.label) === playlistKey(name)) ??
	lead.mode;

const busiest = (rows: readonly Row[]): Row | undefined =>
	[...rows].sort((a, b) => b.humans - a.humans)[0];

export interface PlaylistLive {
	/** An awake legend's name, null when none is awake. */
	legend: string | null;
	/** Today's raid multiplier (2 for "2X"), null with no raid today. */
	raidMultiplier: number | null;
}

const NO_LIVE: PlaylistLive = { legend: null, raidMultiplier: null };

function tagsOf(rows: readonly Row[], live: PlaylistLive): PlaylistTag[] {
	const tags: PlaylistTag[] = [];
	if (rows.some((row) => row.server.dailyRaid)) {
		tags.push({
			kind: "raid",
			label: live.raidMultiplier
				? `${live.raidMultiplier}X raid`
				: "Daily raid",
		});
	}
	if (
		live.legend &&
		rows.some((row) => (row.server.state?.map ?? "").startsWith("mvm_"))
	) {
		tags.push({ kind: "legend", label: `${live.legend} awake` });
	}
	if (rows.some((row) => row.server.state?.seeding)) {
		tags.push({ kind: "seeding", label: "+50% XP" });
	}
	return tags;
}

/**
 * Every playlist with a server up: the most people first, then the most
 * servers, then by name. A playlist with nothing up is left out (no empty
 * tiles).
 */
export function playlistsOf(
	rows: readonly Row[],
	live: PlaylistLive = NO_LIVE,
	thumbnails?: ReadonlyMap<string, string>
): Playlist[] {
	const groups = new Map<string, { name: string; rows: Row[] }>();
	for (const row of rows) {
		if (!isOnline(row)) {
			continue;
		}
		const name = playlistName(row);
		const key = playlistKey(name);
		const group = groups.get(key);
		if (group) {
			group.rows.push(row);
		} else {
			groups.set(key, { name, rows: [row] });
		}
	}
	const out: Playlist[] = [];
	for (const [key, group] of groups) {
		const best = bestRow(group.rows);
		const lead = best ?? busiest(group.rows);
		if (!lead) {
			continue;
		}
		const s = lead.server.state;
		const mode = playlistMode(group.name, lead);
		out.push({
			best,
			cover: coverOf(busiest(group.rows)?.server ?? lead.server, thumbnails),
			key,
			lead,
			line: playlistLine(mode, group.name),
			mode,
			name: group.name,
			next: s?.nextMap ? prettyMap(s.nextMap) : null,
			now: s ? s.mapName || prettyMap(s.map) : null,
			players: group.rows.reduce((sum, row) => sum + row.humans, 0),
			rows: group.rows,
			servers: group.rows.length,
			tags: tagsOf(group.rows, live),
		});
	}
	return out.sort(
		(a, b) =>
			b.players - a.players ||
			b.servers - a.servers ||
			a.name.localeCompare(b.name)
	);
}

/**
 * The playlist on the stage: the player's pick while it is still up, else
 * the one they are in game on, else the busiest.
 */
export function pickPlaylist(
	playlists: readonly Playlist[],
	picked: string | null,
	playingOnServerId: string | null
): Playlist | null {
	return (
		playlists.find((p) => p.key === picked) ??
		playlists.find((p) =>
			p.rows.some((row) => row.server.serverId === playingOnServerId)
		) ??
		playlists[0] ??
		null
	);
}

/** "5 playing", "1 playing", "Nobody yet" for the tile's live count. */
export const playingLabel = (players: number): string =>
	players > 0 ? `${players} playing` : "Nobody yet";
