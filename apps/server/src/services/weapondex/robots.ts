// Which robots of the missions in play carry which weapon (#4586). The robots
// come from ./robot-weapons.json, which `bun run game:robot-weapons` reads
// from the mission files; which missions are in play, from the servers' lists.
// A mission that leaves them leaves the Weapondex, and is back when it returns.
import { setImmediate as nextTurn } from "node:timers/promises";
import { statLines } from "@hype/contracts/balance/stat-words";
import { isHoldable } from "@hype/contracts/mvm/robot-loadout";
import { robotsOf, waveText } from "@hype/contracts/mvm/robot-weapon-rows";
import type {
	MissionRobot,
	MissionWeapons,
} from "@hype/contracts/mvm/robot-weapons";
import {
	WEAPON_DEX_ROBOTS_MAX,
	WEAPON_ROBOTS_PER_PAGE,
	type WeaponDexMission,
	type WeaponDexMissionsResponse,
	type WeaponNoDrop,
	type WeaponRobot,
	type WeaponRobotsResponse,
} from "@hype/contracts/weapons/dex";

import { mapView } from "../inventory/weapon-from";
import { cached, STALE_MS } from "../stats/cache";
import { catalogue } from "../stats/mission-records";
import { mvmDrops } from "./chances";
import file from "./robot-weapons.json";
import { cardWeapon } from "./weapons";

/** Staff change the servers' lists: shown within this time. */
const INDEX_MS = 5 * 60_000;
/** Missions read before the server does something else. */
const AT_ONCE = 20;

/** One weapon of one robot. Its line is read again when a page shows it. */
interface Carried {
	/** Its place among the weapons of the robot. */
	at: number;
	card: number;
	/** With stats of the mission's own. */
	custom: boolean;
	line: string;
	mission: string;
	/** What the robot is called. */
	name: string;
	noDrop: WeaponNoDrop | null;
	/** What its row shows: two robots with the same are one row (#6476). */
	shows: string;
}

export interface RobotIndex {
	byCard: Map<number, Carried[]>;
	missions: Map<string, WeaponDexMission>;
	/** The names of the robots, by the alphabet. */
	names: string[];
}

export interface RobotFilter {
	map?: string;
	mission?: string;
	robot?: string;
}

const MISSIONS: Readonly<Record<string, string>> = file;
/** Another mission with the very same robots. */
const SAME_AS = /^=(.+)$/;

/** The robots of a mission, one a line; undefined for one without a file. */
function linesOf(mission: string): string[] | undefined {
	const text = MISSIONS[mission];
	const twin = text ? SAME_AS.exec(text)?.[1] : undefined;
	return (twin ? MISSIONS[twin] : text)?.split("\n").filter(Boolean);
}

type Weapon = MissionWeapons["robots"][number]["weapons"][number];

const statsOf = (attributes: Weapon["attributes"]) =>
	statLines(attributes.map(([stat, value]) => ({ name: stat, value })));

/** A robot without a name of its own has the one of its class. */
const robotName = ({ cls, name }: MissionRobot): string =>
	name || cls.charAt(0).toUpperCase() + cls.slice(1);

function noDropOf(
	{ buster }: MissionRobot,
	{ use }: Weapon,
	entity: string
): WeaponNoDrop | null {
	if (buster) {
		return "buster";
	}
	if (use !== "main") {
		return "use";
	}
	return isHoldable(entity) ? null : "weapon";
}

/** The stats as they show; the files repeat the same few over and over. */
const shownStats = new Map<string, string>();

function statsText(attributes: Weapon["attributes"]): string {
	if (attributes.length === 0) {
		return "";
	}
	const raw = JSON.stringify(attributes);
	const known = shownStats.get(raw);
	if (known !== undefined) {
		return known;
	}
	const text = statsOf(attributes)
		.map((stat) => stat.text)
		.join("\n");
	shownStats.set(raw, text);
	return text;
}

function carriedOn(mission: string, line: string): Carried[] {
	return robotsOf(line).flatMap((robot) =>
		robot.weapons.flatMap((weapon, at) => {
			const card = cardWeapon(weapon.id);
			if (!card) {
				return [];
			}
			const name = robotName(robot);
			const noDrop = noDropOf(robot, weapon, card.entity);
			return [
				{
					at,
					card: card.id,
					custom: weapon.attributes.length > 0,
					line,
					mission,
					name,
					noDrop,
					shows: JSON.stringify([
						card.id,
						name,
						robot.cls,
						robot.giant,
						weapon.use,
						waveText(robot.waves),
						weapon.title,
						noDrop,
						statsText(weapon.attributes),
					]),
				},
			];
		})
	);
}

/** The rows of a mission, those that show the same as one. */
function rowsOn(mission: string, lines: readonly string[]): Carried[] {
	const rows = new Map<string, Carried>();
	for (const row of lines.flatMap((line) => carriedOn(mission, line))) {
		const same = rows.get(row.shows);
		if (same) {
			same.custom ||= row.custom;
		} else {
			rows.set(row.shows, row);
		}
	}
	return [...rows.values()];
}

/** The last index, and the missions it was made from. */
let made: { from: string; index: RobotIndex } | null = null;

/**
 * The robots of the missions in play. Only the servers' lists change while the
 * server runs: with the same missions the last index stays. Making it reads
 * every robot again, a second of work and a jump in memory (#5724).
 */
async function readIndex(): Promise<RobotIndex> {
	const listed = [...(await catalogue()).values()]
		.filter(({ unused }) => !unused)
		.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
	const from = JSON.stringify(
		listed.map(({ id, map, name }) => [id, map, name])
	);
	if (made?.from === from) {
		return made.index;
	}
	const byCard: RobotIndex["byCard"] = new Map();
	const missions: RobotIndex["missions"] = new Map();
	const names = new Set<string>();
	for (const [count, { id, map, name }] of listed.entries()) {
		if (count % AT_ONCE === 0) {
			// biome-ignore lint/performance/noAwaitInLoops: thousands of robots, so other requests go in between
			await nextTurn();
		}
		const lines = linesOf(id);
		if (!lines) {
			continue;
		}
		missions.set(id, { id, map, name });
		for (const row of rowsOn(id, lines)) {
			names.add(row.name);
			const rows = byCard.get(row.card);
			if (rows) {
				rows.push(row);
			} else {
				byCard.set(row.card, [row]);
			}
		}
	}
	const index: RobotIndex = {
		byCard,
		missions,
		names: [...names].sort((a, b) => a.localeCompare(b)),
	};
	made = { from, index };
	return index;
}

export const robotIndex = (): Promise<RobotIndex> =>
	cached("weapondex:robots", INDEX_MS, readIndex, STALE_MS);

/** Whether a robot is one that was asked for. */
function matcher(
	{ map, mission, robot }: RobotFilter,
	{ missions, names }: RobotIndex
): (row: Carried) => boolean {
	const word = robot?.trim().toLowerCase();
	// A name that is somebody's means that robot; half a name, all with it.
	const whole = names.some((name) => name.toLowerCase() === word);
	return (row) =>
		(!mission || row.mission === mission) &&
		(!map || missions.get(row.mission)?.map === map) &&
		(!word ||
			(whole
				? row.name.toLowerCase() === word
				: row.name.toLowerCase().includes(word)));
}

/** The cards with a robot that was asked for. */
export async function carriedCards(filter: RobotFilter): Promise<number[]> {
	const index = await robotIndex();
	const matches = matcher(filter, index);
	return [...index.byCard]
		.filter(([, rows]) => rows.some(matches))
		.map(([card]) => card)
		.sort((a, b) => a - b);
}

/** Names of robots with `text` in them; those that start with it first. */
export async function robotNames(text: string): Promise<string[]> {
	const word = text.trim().toLowerCase();
	const { names } = await robotIndex();
	const found = names.filter((name) => name.toLowerCase().includes(word));
	const starts = (name: string) => name.toLowerCase().startsWith(word);
	return [
		...found.filter(starts),
		...found.filter((name) => !starts(name)),
	].slice(0, WEAPON_DEX_ROBOTS_MAX);
}

async function readMissions(): Promise<WeaponDexMissionsResponse> {
	const { missions } = await robotIndex();
	const all = [...missions.values()];
	const maps = await Promise.all(
		[...new Set(all.map(({ map }) => map))].map(async (id) => ({
			id,
			title: (await mapView(id)).title,
		}))
	);
	return {
		maps: maps.sort((a, b) => a.title.localeCompare(b.title)),
		missions: all,
	};
}

/** The missions in play with robots, and their maps. */
export const weaponDexMissions = (): Promise<WeaponDexMissionsResponse> =>
	cached("weapondex:missions", INDEX_MS, readMissions, STALE_MS);

async function robotView(
	{ at, line, mission, name, noDrop }: Carried,
	{ missions }: RobotIndex
): Promise<WeaponRobot[]> {
	const [robot] = robotsOf(line);
	const weapon = robot?.weapons[at];
	const played = missions.get(mission);
	if (!(robot && weapon && played)) {
		return [];
	}
	const [drop] = mvmDrops();
	const chance = robot.giant ? drop?.giantChancePct : drop?.chancePct;
	const { name: page, title } = await mapView(played.map);
	return [
		{
			chancePct: noDrop ? null : (chance ?? null),
			cls: robot.cls,
			giant: robot.giant,
			map: { id: played.map, name: page, title },
			mission: { id: played.id, name: played.name },
			name,
			noDrop,
			stats: statsOf(weapon.attributes),
			title: weapon.title ?? null,
			use: weapon.use,
			waves: waveText(robot.waves).replaceAll(" ", ", "),
		},
	];
}

/** One page of the robots that carry a weapon, by the name of their mission. */
export async function weaponRobots(
	card: number,
	filter: RobotFilter & { drops: boolean; page: number }
): Promise<WeaponRobotsResponse> {
	const index = await robotIndex();
	const matches = matcher(filter, index);
	const rows = (index.byCard.get(card) ?? []).filter(
		(row) => matches(row) && !(filter.drops && row.noDrop)
	);
	const pages = Math.max(1, Math.ceil(rows.length / WEAPON_ROBOTS_PER_PAGE));
	const page = Math.min(filter.page, pages);
	const from = (page - 1) * WEAPON_ROBOTS_PER_PAGE;
	const robots = await Promise.all(
		rows
			.slice(from, from + WEAPON_ROBOTS_PER_PAGE)
			.map((row) => robotView(row, index))
	);
	return { page, pages, robots: robots.flat(), total: rows.length };
}
