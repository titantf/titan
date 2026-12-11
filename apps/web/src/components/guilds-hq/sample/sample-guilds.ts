// Made-up guilds for the sample parts of the HQ (until real data). Every name says it is a sample.

import {
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
	GUILD_SEATS_PER_PURCHASE,
	guildLevel,
	weekScore,
} from "@hype/contracts/guilds-rules";
import {
	type BoardPeriod,
	type BoardRow,
	GUILD_COLORS,
	GUILD_EMBLEMS,
	type GuildFlag,
	type GuildJoinMode,
	type GuildsBoard,
	type HqPlayer,
} from "../types";

/** The sample guilds were "created" about five weeks apart, the first one first. */
export const sampleCreatedAt = (index: number): string =>
	new Date(Date.UTC(2024, 2, 9 + index * 37, 12)).toISOString();

/** Seats a sample guild of this size would have bought (base 25, steps of 5). */
export const sampleSeats = (members: number): number =>
	Math.min(
		GUILD_MAX_SEATS,
		Math.max(
			GUILD_BASE_SEATS,
			Math.ceil(members / GUILD_SEATS_PER_PURCHASE) * GUILD_SEATS_PER_PURCHASE
		)
	);

/** A small seeded generator (Park-Miller), the same on server and browser. */
export function seeded(seed: number): () => number {
	const modulus = 2_147_483_647;
	let state = (Math.abs(Math.floor(seed)) % (modulus - 1)) + 1;
	return () => {
		state = (state * 48_271) % modulus;
		return (state - 1) / (modulus - 1);
	};
}

const NAMES: [tag: string, name: string][] = [
	["TEST", "Test Rocketeers"],
	["DEMO", "Demo Knights"],
	["FAKE", "Fake Fortress"],
	["LOREM", "Lorem Legion"],
	["DUMMY", "Dummy Division"],
	["EXMPL", "Example Engies"],
	["SBOX", "Sandbox Snipers"],
	["STUB", "Stub Squad"],
	["PLACE", "Placeholder Pals"],
	["FIXT", "Fixture Five"],
	["TRIAL", "Trial Troopers"],
	["SAP", "Sample Sappers"],
	["MOCK", "Mock Medics"],
	["DRAFT", "Draft Demomen"],
	["PROTO", "Proto Pyros"],
	["BETA", "Beta Brigade"],
	["SPEC", "Specimen Spies"],
	["FILL", "Filler Fighters"],
	["PRTND", "Pretend Platoon"],
	["MKUP", "Mockup Militia"],
	["EGL", "Example Eagles"],
	["STAGE", "Staging Scouts"],
	["SMPL", "Sample Soldiers"],
	["DRY", "Dry Run Demos"],
];

/** This week's scores, best first. The viewer's guild is 12th. */
const WEEK_SCORES = [
	61_240, 58_910, 57_330, 55_060, 52_470, 50_180, 48_720, 47_250, 45_930,
	44_310, 43_620, 42_800, 41_150, 39_120, 38_400, 36_050, 33_900, 31_480,
	28_760, 25_300, 21_940, 17_600, 12_250, 6480,
];

export const MY_TAG = "SAP";
/** The sample guild's XP: level 6, 3,900 into it. */
export const MY_XP = 18_900;
export const RIVAL_TAG = "MOCK";

const JOIN_MODES: GuildJoinMode[] = ["request", "open", "invite", "open"];

export const sampleFlag = (index: number): GuildFlag => {
	const [tag = "SMP", name = "Sample"] = NAMES[index] ?? [];
	const mine = tag === MY_TAG;
	return {
		color: mine
			? "#3b82f6"
			: (GUILD_COLORS[(index * 3 + 2) % GUILD_COLORS.length] ?? "#64748b"),
		emblem: mine
			? "rocket"
			: (GUILD_EMBLEMS[
					(index * 7 + 2 + Math.floor(index / 10) * 3) % GUILD_EMBLEMS.length
				] ?? "shield"),
		id: `sample-guild-${tag.toLowerCase()}`,
		name,
		// Stored once a guild reaches level 2; here only the viewer's has one.
		pattern: mine ? "chevron" : null,
		tag,
	};
};

export const flagByTag = (tag: string): GuildFlag =>
	sampleFlag(
		Math.max(
			0,
			NAMES.findIndex(([t]) => t === tag)
		)
	);

const SEASON_WEEKS = 4;

/** The board for one period. `myScore` replaces the viewer's weekly score. */
export function sampleBoard(
	period: BoardPeriod,
	{
		inGuild,
		myScore,
		myYesterday,
	}: {
		inGuild: boolean;
		myScore?: number;
		/** Where the viewer's guild stood yesterday (week board), as the HQ says. */
		myYesterday?: number | null;
	}
): GuildsBoard {
	const rand = seeded(period.length * 977);
	const rows = NAMES.map(([tag], index) => {
		const week =
			tag === MY_TAG && myScore !== undefined
				? myScore
				: (WEEK_SCORES[index] ?? 0);
		const members = 6 + Math.floor(rand() * 44);
		const drift = 0.82 + rand() * 0.36;
		const xp =
			tag === MY_TAG
				? MY_XP
				: Math.round(4000 + (NAMES.length - index) * 2100 * drift);
		let score = week;
		if (period === "season") {
			score = Math.round((week * SEASON_WEEKS * drift) / 10) * 10;
		} else if (period === "all") {
			score = xp;
		}
		return {
			counted: Math.min(15, members),
			createdAt: sampleCreatedAt(index),
			guild: sampleFlag(index),
			joinMode: JOIN_MODES[index % JOIN_MODES.length] ?? "request",
			level: guildLevel(xp).level,
			memberCount: tag === MY_TAG ? 23 : members,
			seats: sampleSeats(tag === MY_TAG ? 23 : members),
			moved: Math.round((rand() - 0.5) * 5),
			score,
		};
	})
		.sort((a, b) => b.score - a.score)
		.map(({ moved, ...row }, index): BoardRow => {
			const position = index + 1;
			const own = row.guild.tag === MY_TAG && period === "week" && myYesterday;
			const yesterday = own || Math.max(1, position + moved);
			return {
				...row,
				position,
				// The newest guild was not on the board yesterday.
				positionYesterday: row.guild.tag === "DRY" ? null : yesterday,
			};
		});
	return {
		mine: inGuild ? (rows.find((r) => r.guild.tag === MY_TAG) ?? null) : null,
		rows,
	};
}

const PLAYER_NAMES = [
	"Juno",
	"Mika",
	"Sava",
	"Quill",
	"Bram",
	"Odalys",
	"Taro",
	"Ilse",
	"Wren",
	"Kip",
	"Zed",
	"Nori",
	"Pax",
	"Lumi",
	"Dov",
	"Ansel",
	"Fen",
	"Rook",
	"Tavi",
	"Esme",
	"Hale",
	"Yuki",
	"Cato",
];

/** Player 0 is the viewer. */
export const samplePlayer = (index: number): HqPlayer => {
	const name = PLAYER_NAMES[index % PLAYER_NAMES.length] ?? "Sample";
	return {
		avatar: `/demo/avatars/${String(index % 12).padStart(2, "0")}.svg`,
		name,
		steamId: `7656119900000${String(1000 + index)}`,
		userId: `sample-user-${index}`,
	};
};

export const VIEWER = samplePlayer(0);

/** Weekly points of the 23 sample members by player index (0: the viewer). */
export const MEMBER_POINTS = [
	3180, 6420, 5180, 4730, 4210, 3650, 2940, 2610, 2280, 1950, 1620, 1340, 1090,
	880, 720, 540, 310, 120, 0, 0, 0, 0, 0,
];

export const baseScore = weekScore(MEMBER_POINTS).score;
