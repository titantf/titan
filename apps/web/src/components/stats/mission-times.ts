import { BALANCE_LISTS, isBalanceList } from "@hype/contracts/balance/lists";
import {
	MISSION_INVALID_REASONS,
	MISSION_TIME_GROUPS,
	type MissionAfk,
	type MissionBestStars,
	type MissionBestTimes,
	type MissionInvalid,
	type MissionListVersion,
	type MissionPlayedOn,
	type MissionTimeGroup,
	type MissionTimeMission,
	type MissionTimePlayer,
	type MissionTimeRow,
	openingGroup,
	UNKNOWN_VERSION,
} from "@hype/contracts/mission-times";
import type { Route } from "next";

import { countLabel } from "@/lib/format";
import { listHref, type PageSearchParams, paramOf } from "@/lib/search-query";

import { formatRaceTime } from "./format";
import { missionWithMap } from "./mission-name";
import { MISSIONS_PATH, missionPath } from "./mission-path";

const LEADING_ZERO = /^0/;

/** The MvM records page (#1443). */
export const MISSION_TIMES_PATH = MISSIONS_PATH;

/** What a mission's records are narrowed to. */
export interface MissionChoice {
	/** Runs with the extended upgrades. */
	extended?: boolean;
	/** The runs that do not count too. */
	invalid?: boolean;
	season?: number | null;
	team?: number | null;
	/** Runs on one version of a weapon list: "x1000:2" or "unknown". */
	version?: string | null;
	/** Without this and `extended` the API picks the first group with a time. */
	x1000?: boolean;
}

const WHOLE = /^\d{1,4}$/;
const VERSION_NUMBER = /^\d{1,10}$/;

const upTo =
	(max: number) =>
	(text: string): boolean =>
		WHOLE.test(text) && Number(text) >= 1 && Number(text) <= max;

const isOnOff = (text: string): boolean => text === "0" || text === "1";

/** "x1000:2" or "unknown". */
function isVersion(text: string): boolean {
	const at = text.lastIndexOf(":");
	return (
		text === UNKNOWN_VERSION ||
		(at > 0 &&
			isBalanceList(text.slice(0, at)) &&
			VERSION_NUMBER.test(text.slice(at + 1)))
	);
}

/** What the API takes for each choice of a board. */
const CHOICES: Record<keyof MissionChoice, (text: string) => boolean> = {
	extended: isOnOff,
	invalid: isOnOff,
	season: upTo(1000),
	team: upTo(100),
	version: isVersion,
	x1000: isOnOff,
};

/** The choices of the address for the API. One that cannot be is left out. */
export const missionChoices = (
	params: PageSearchParams
): Partial<Record<keyof MissionChoice, string>> =>
	Object.fromEntries(
		Object.entries(CHOICES)
			.map(([key, isChoice]) => [key, paramOf(params, key), isChoice] as const)
			.filter(([, text, isChoice]) => isChoice(text))
			.map(([key, text]) => [key, text])
	);

/** The records of one mission. */
export const missionTimesHref = (
	id: string,
	{ extended, invalid, season, team, version, x1000 }: MissionChoice = {}
): Route =>
	listHref(missionPath(id), {
		season,
		team,
		x1000: x1000 === undefined ? null : Number(x1000),
		...(extended ? { extended: 1, x1000: x1000 ? 1 : null } : {}),
		invalid: invalid ? 1 : null,
		version,
	}) as Route;

/**
 * A run's time, as the game says it: "4:12.345", "1:04:12.345". Times from
 * before the milliseconds (#1832) are not `exact`: "4:12", "1:04:12".
 */
export const missionTime = (seconds: number, exact = false): string =>
	formatRaceTime(seconds, exact ? 3 : 0).replace(LEADING_ZERO, "");

/** "Solo", "4 players". */
export const teamLabel = (size: number): string =>
	size === 1 ? "Solo" : countLabel(size, "player");

type Timed = MissionBestTimes & Pick<MissionTimeMission, "exact">;

/** A mission's fastest time, and the upgrades it was made with unless normal. */
export function bestTimeOf(
	mission: Timed
): { mode: string | null; time: string } | null {
	const group = openingGroup(mission);
	const seconds = mission[group.best];
	if (seconds === null) {
		return null;
	}
	return {
		mode: group === MISSION_TIME_GROUPS[0] ? null : group.label.toLowerCase(),
		time: missionTime(seconds, mission.exact.includes(group.best)),
	};
}

/** The same in one line: "5:12 (x1000)". */
export function bestTime(mission: Timed): string | null {
	const best = bestTimeOf(mission);
	return best?.mode ? `${best.time} (${best.mode})` : (best?.time ?? null);
}

/** The words under a link to a mission's records, and in a search. */
export function missionDescription(mission: MissionTimeMission): string {
	const name = missionWithMap(mission);
	const best = bestTime(mission);
	return best
		? `Best time on ${name} on Titan: ${best}. See the fastest teams and the best time of each wave.`
		: `${name} on Titan: nobody has a ranked time yet. See the rewards and where to play it.`;
}

/**
 * The most stars of a mission, whatever the difficulty: a tie goes to `opening`,
 * the one its page opens with. `null` without any.
 */
export function mostStars(
	stars: MissionBestStars | undefined,
	opening: MissionTimeGroup
): { group: MissionTimeGroup; stars: number } | null {
	let most: { group: MissionTimeGroup; stars: number } | null = null;
	for (const group of [opening, ...MISSION_TIME_GROUPS]) {
		const count = stars?.[group.best];
		if (count !== undefined && count > (most?.stars ?? 0)) {
			most = { group, stars: count };
		}
	}
	return most;
}

/** "Cash set by command, wave 3". */
export function invalidText({ reason, wave }: MissionInvalid): string {
	const why = MISSION_INVALID_REASONS[reason];
	if (wave === undefined) {
		return why;
	}
	return `${why}, ${wave === 0 ? "before wave 1" : `wave ${wave}`}`;
}

/** "x1000 v2". */
export const versionLabel = ({ list, version }: MissionListVersion): string =>
	`${BALANCE_LISTS[list].label} v${version}`;

/**
 * The weapon lists a run was played on: "x1000 v2, x1000 MvM v0". `null` on
 * the game's own weapons, which have no versions.
 */
export function versionText(
	{ versions }: MissionPlayedOn,
	x1000: boolean
): string | null {
	if (!versions) {
		return x1000 ? "Version unknown" : null;
	}
	return versions.lists.map(versionLabel).join(", ") || null;
}

/** Names of the run modifiers, which the game sends as one word. */
const MOD_NAMES: Record<string, string> = {
	bloodlust: "Bloodlust",
	chaos: "Chaos",
	fast: "Fast mode",
	glass: "Glass Cannon",
	gravity: "Low Gravity",
	hardcore: "Hardcore",
	norespawns: "No Respawns",
};

/** "Fast mode, Chaos"; `null` for a run without any. */
export const modsText = ({ mods }: MissionPlayedOn): string | null =>
	mods?.map((mod) => MOD_NAMES[mod] ?? mod).join(", ") || null;

const STEAM_ID64 = /^\d{17}$/;

/**
 * Whether a player can be named. Runs of the first years were saved with the
 * last digit of the Steam ID cut off, which leads to nobody.
 */
export const isNamed = ({ player, steamId }: MissionTimePlayer): boolean =>
	Boolean(player) || STEAM_ID64.test(steamId);

/** Won waves a player was there for, the ones they were AFK in too. */
export const wavesThere = ({
	afk,
	wavesPlayed,
}: Pick<MissionTimePlayer, "afk" | "wavesPlayed">): number | undefined =>
	wavesPlayed === undefined ? undefined : wavesPlayed + (afk?.waves ?? 0);

/** "Joined midway, 7 of 10 waves"; `null` for a player of the whole run. */
export function joinedMidway(
	player: MissionTimePlayer,
	waves: number | undefined
): string | null {
	const there = wavesThere(player);
	return there !== undefined && waves !== undefined && there < waves
		? `Joined midway, ${there} of ${waves} waves`
		: null;
}

const MINUTE = 60;

const roughTime = (seconds: number): string =>
	seconds < MINUTE
		? `${Math.round(seconds)} s`
		: `${Math.round(seconds / MINUTE)} min`;

/** Beside an AFK mark: "4 min of 11 min, 3 waves do not count for them". */
export function afkText({ counts, of, seconds, waves }: MissionAfk): string {
	const time = `${roughTime(seconds)} of ${roughTime(of)}`;
	if (!counts) {
		return `${time}, does not count for them`;
	}
	return waves
		? `${time}, ${countLabel(waves, "wave")} ${waves === 1 ? "does" : "do"} not count for them`
		: time;
}

/** Which extra columns a board has: only what its runs were saved with. */
export const runColumns = (rows: readonly Omit<MissionTimeRow, "rank">[]) => ({
	creditGrade: rows.some((row) => row.creditGrade !== undefined),
	lostTries: rows.some((row) => row.lostTries > 0),
	stars: rows.some((row) => row.stars !== undefined),
});
