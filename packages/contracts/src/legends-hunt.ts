// Defeat the 7 Legends: the season event of Return of the Legends. Seven
// legend bosses wake one by one through the season; each has one health pool
// shared by every game server. Mounted at /api/legends (routes/legends.ts).
//
// The roster (who the legends are) is data, never code: an admin loads it with
// PUT /api/legends/admin/roster from a private file. Nothing names a player.
//
// It is a community boss fight: everything players do on any titan server
// deals damage to the legend at the front (legends-damage.ts has the table).
import { z } from "zod";

import {
	LEGEND_MODIFIERS,
	LEGEND_TIER_IDS,
	legendFightSchema,
} from "./legends-fight";
import {
	type RotationTurn,
	rotationNextTurn,
	rotationSchedule,
	rotationTurnAt,
} from "./legends-rotation";

export * from "./flair-legends";
export * from "./legends-damage";
export * from "./legends-fight";
export * from "./legends-heal";
export * from "./legends-rotation";

/** Seven legends, always. */
export const LEGEND_COUNT = 7;

/** Roman numerals of the slots, I to VII. */
export const LEGEND_NUMERALS = [
	"I",
	"II",
	"III",
	"IV",
	"V",
	"VI",
	"VII",
] as const;

export const LEGEND_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
export type LegendClass = (typeof LEGEND_CLASSES)[number];

/** A class in plain words, for the cards. */
export const LEGEND_CLASS_LABEL: Record<LegendClass, string> = {
	demoman: "Demoman",
	engineer: "Engineer",
	heavy: "Heavy",
	medic: "Medic",
	pyro: "Pyro",
	scout: "Scout",
	sniper: "Sniper",
	soldier: "Soldier",
	spy: "Spy",
};

/** Team colour of a legend's card and banner (never orange). */
export const LEGEND_TEAMS = ["red", "blu"] as const;
export type LegendTeam = (typeof LEGEND_TEAMS)[number];

/**
 * - `asleep`: wakes at `wakesAt`.
 * - `awake`: on the game servers now; its pool goes down with every hit.
 * - `beaten`: the pool reached zero before the season ended.
 * - `escaped`: still standing when the season ended; nobody gets its reward.
 */
export const LEGEND_STATUSES = [
	"asleep",
	"awake",
	"beaten",
	"escaped",
] as const;
export type LegendStatus = (typeof LEGEND_STATUSES)[number];

/**
 * The twist of a legend in the fight, read by the game plugin
 * (titan-legends). Taken from how the player plays, never from a label about
 * the person. `none` while it is not known; `mimic` borrows one of the others
 * each time the legend wakes (for a legend whose play style is not known).
 */
export const LEGEND_POWERS = [
	"none",
	"sentryNest",
	"rocketJump",
	"larper",
	"arrowVolley",
	"revengeCrits",
	"cloak",
	"kritzkrieg",
	"brawl",
	"mimic",
	/** The Larper's old key (Barrage, before #973): the plugin reads it as `larper`. */
	"barrage",
] as const;
export type LegendPower = (typeof LEGEND_POWERS)[number];

/**
 * A legend's signature skill (#867), cast by the game plugin
 * (titan-legends/signature.sp) on top of its power, keyed by the roster's
 * power (old key `barrage` as `larper`). Warned in chat and on screen
 * (`warning`, after the title "Legend I · Name"), lands `windupSeconds`
 * later, then waits `cooldownSeconds`; at most `perFight` casts each time the
 * legend joins a server. Targets: the other team; both where it is neutral.
 */
export interface LegendSignature {
	cooldownSeconds: number;
	name: string;
	perFight: number;
	/** What it does, in one or two plain sentences (the site's legend card). */
	text: string;
	/** The plugin's chat and center text after the legend's title (s_sSigWarnings). */
	warning: string;
	windupSeconds: number;
}

export const LEGEND_SIGNATURES: Partial<Record<LegendPower, LegendSignature>> =
	{
		arrowVolley: {
			cooldownSeconds: 30,
			name: "Hunter's Mark",
			perFight: 5,
			text: "Marks the nearest players within 2500 units for death (1, plus 1 per 6 players on the server, up to 4). 3 s later he shoots each one still in range, through walls, for 40% of their max health.",
			warning: "is marking targets! Get out of his range!",
			windupSeconds: 3,
		},
		brawl: {
			cooldownSeconds: 25,
			name: "Wall of Text",
			perFight: 6,
			text: "Shouts a shockwave: everyone within 500 units (plus 15 per player on the server, up to 800) takes 25% of their max health, is thrown back and slowed for 2 s.",
			warning: "is winding up a shout! Get back!",
			windupSeconds: 2,
		},
		cloak: {
			cooldownSeconds: 30,
			name: "Backstab Tour",
			perFight: 5,
			text: "Vanishes, then appears behind one player a second (1, plus 1 per 8 players on the server, up to 3), starting with whoever hurt him most, and stabs each for 60% of their max health.",
			warning: "has vanished! Watch your back!",
			windupSeconds: 2,
		},
		kritzkrieg: {
			cooldownSeconds: 50,
			name: "Nuclear Option",
			perFight: 3,
			text: "Calls in Titan's nuke on the spots where most players stand: 1 nuke, 2 with 8 or more players on the server, 3 with 16 or more. A countdown runs on screen, then the blast kills everyone within 1200 units of the marked spot.",
			warning: "is calling in a NUKE! Get away from the marked spot!",
			windupSeconds: 3,
		},
		larper: {
			cooldownSeconds: 30,
			name: "Banner Barrage",
			perFight: 5,
			text: "Plants his banner and marks the spot under the nearest players within 1500 units (1, plus 1 per 6 players on the server, up to 4). 2.5 s later rockets rain on each marked spot: everyone still within 200 units of one takes 30% of their max health.",
			warning:
				"plants his banner and calls in rockets! Get off the marked spots!",
			windupSeconds: 2.5,
		},
		mimic: {
			cooldownSeconds: 25,
			name: "Purple Inferno",
			perFight: 6,
			text: "Sends out rings of fire a second apart (1, plus 1 per 8 players on the server, up to 3): everyone within 650 units is set alight, pushed back and takes 10% of their max health.",
			warning: "takes a deep breath! Get away from the fire!",
			windupSeconds: 2,
		},
		revengeCrits: {
			cooldownSeconds: 30,
			name: "Thread Lock",
			perFight: 5,
			text: "A bell rings and everyone within 500 units (plus 15 per player on the server, up to 800) is stunned in place for 2 s and takes 10% of their max health.",
			warning: "is locking the thread! Get away from him!",
			windupSeconds: 2.5,
		},
	};

/** Share of the pool a legend heals when a server loses a wave to it. */
export const LEGEND_HEAL_SHARE = 0.02;
/** Most damage one hit may score (titan-seasonal/boss.sp MAX_BOSS_DAMAGE). */
export const LEGEND_MAX_HIT = 150;
/** Players listed on a legend's card. */
export const LEGEND_TOP_COUNT = 10;
/** The last legend wakes at least this many days before the season ends. */
export const LEGEND_LAST_WAKE_DAYS_BEFORE_END = 5;
/** Robot health bounds on one server (one spawn's bar); the most is LEGENDS_ROBOT_MAX of titan-legends (x1000, #1464). */
export const LEGEND_ROBOT_HEALTH_MIN = 1000;
export const LEGEND_ROBOT_HEALTH_MAX = 10_000_000;
/** Pool bounds (sized so an average legend falls in about 3 days). */
export const LEGEND_POOL_MIN = 10_000;
export const LEGEND_POOL_MAX = 2_000_000_000;

const DAY_MS = 86_400_000;

/**
 * Wake times of the seven legends: evenly from `launch`, the last at least
 * five days before `seasonEnd`. Whole days apart when the span allows (the
 * spec's launch on 14 Dec 20:00 SGT gives 14, 16, ... 26 Dec at 20:00 SGT),
 * otherwise an even split of the span. A span of zero or less wakes all of
 * them at launch.
 */
export function legendWakeTimes(
	launch: Date,
	seasonEnd: Date,
	count: number = LEGEND_COUNT
): Date[] {
	const lastAllowed =
		seasonEnd.getTime() - LEGEND_LAST_WAKE_DAYS_BEFORE_END * DAY_MS;
	const span = Math.max(0, lastAllowed - launch.getTime());
	const gaps = Math.max(1, count - 1);
	const wholeDays = Math.floor(span / gaps / DAY_MS);
	const step = wholeDays >= 1 ? wholeDays * DAY_MS : Math.floor(span / gaps);
	return Array.from(
		{ length: count },
		(_, i) => new Date(launch.getTime() + i * step)
	);
}

/**
 * From this moment every legend is awake (#871): the community fight rotates
 * through all seven every day (legends-rotation.ts) and the game spawns any
 * of them, so the wake dates of the roster only matter before it.
 */
export const LEGENDS_ALL_AWAKE_AT = new Date("2026-12-19T00:00:00.000Z");

/** When a legend with the roster's `wakesAt` is awake from. */
export function legendAwakeFrom(wakesAt: Date): Date {
	return wakesAt.getTime() < LEGENDS_ALL_AWAKE_AT.getTime()
		? wakesAt
		: LEGENDS_ALL_AWAKE_AT;
}

/** Status of a legend at `now` (pure; the API and its tests share it). */
export function legendStatusAt(
	legend: { beatenAt: Date | null; wakesAt: Date },
	seasonEnd: Date,
	now: Date
): LegendStatus {
	if (legend.beatenAt) {
		return "beaten";
	}
	if (now.getTime() >= seasonEnd.getTime()) {
		return "escaped";
	}
	return now.getTime() >= legendAwakeFrom(legend.wakesAt).getTime()
		? "awake"
		: "asleep";
}

/* ------------------------------- public read ------------------------------ */

export const legendPlayerSchema = z.object({
	name: z.string(),
	steamId: z.string(),
});
export type LegendPlayer = z.infer<typeof legendPlayerSchema>;

export const legendTopEntrySchema = z.object({
	damage: z.number().int(),
	name: z.string(),
	rank: z.number().int(),
	steamId: z.string(),
});

export const legendSchema = z.object({
	/** Art of the player (https URL), or null for none. */
	art: z.string().nullable(),
	beatenAt: z.string().nullable(),
	/** Main class, or null while it is not known. */
	className: z.enum(LEGEND_CLASSES).nullable(),
	/**
	 * The community fight (phase, today's orders, the vote) while the legend
	 * is awake; null otherwise. Optional for readers of an older API.
	 */
	fight: legendFightSchema.nullable().optional(),
	/** Who landed the last hit, once beaten. */
	finalBlow: legendPlayerSchema.nullable(),
	/** Pool left (0 once beaten). */
	health: z.number().int(),
	maxHealth: z.number().int(),
	name: z.string(),
	numeral: z.enum(LEGEND_NUMERALS),
	/** The power in a sentence, for the card. */
	power: z.string(),
	slot: z.number().int().min(1).max(LEGEND_COUNT),
	status: z.enum(LEGEND_STATUSES),
	team: z.enum(LEGEND_TEAMS),
	/** Top damage, at most `LEGEND_TOP_COUNT`. */
	top: z.array(legendTopEntrySchema),
	wakesAt: z.string(),
	/** Weapons in plain words ("Rescue Ranger"). */
	weapons: z.array(z.string()),
});
export type Legend = z.infer<typeof legendSchema>;

/** One turn of the rotation, for the API. */
export const legendRotationTurnSchema = z.object({
	endsAt: z.string(),
	numeral: z.enum(LEGEND_NUMERALS),
	slot: z.number().int().min(1).max(LEGEND_COUNT),
	startsAt: z.string(),
});
export type LegendRotationTurn = z.infer<typeof legendRotationTurnSchema>;

export const legendRotationSchema = z.object({
	/** The turn running now: its legend is the target. */
	current: legendRotationTurnSchema,
	/** The turn after it (the first of tomorrow after the last of today). */
	next: legendRotationTurnSchema,
	/** True on the days that run VII to I. */
	reversed: z.boolean(),
	/** Every turn of today (UTC), in order. */
	today: z.array(legendRotationTurnSchema),
});
export type LegendRotation = z.infer<typeof legendRotationSchema>;

/** The rotation at `now`, as the API sends it. */
export function legendRotationAt(now: Date): LegendRotation {
	const view = (turn: RotationTurn): LegendRotationTurn => ({
		endsAt: turn.endsAt.toISOString(),
		numeral: LEGEND_NUMERALS[turn.slot - 1] ?? "I",
		slot: turn.slot,
		startsAt: turn.startsAt.toISOString(),
	});
	const current = rotationTurnAt(now, LEGEND_COUNT);
	return {
		current: view(current),
		next: view(rotationNextTurn(current, LEGEND_COUNT)),
		reversed: current.reversed,
		today: rotationSchedule(now, LEGEND_COUNT).map(view),
	};
}

/** `GET /api/legends`: the hunt (cached a few seconds). */
export const legendsHuntSchema = z.object({
	/** Every legend is beaten: the crest flies. */
	allBeaten: z.boolean(),
	/** End of the season (the hunt ends with it). */
	endsAt: z.string(),
	legends: z.array(legendSchema),
	/**
	 * Always true: the hunt has no off switch since #1377. Kept for readers
	 * of this shape.
	 */
	open: z.boolean(),
	/**
	 * The community fight's rotation now (#871): today's turns, the one
	 * running and the next. Optional for readers of an older API; the same
	 * comes from `rotationTurnAt` and `rotationSchedule` on any clock.
	 */
	rotation: legendRotationSchema.optional(),
	season: z.number().int(),
});
export type LegendsHunt = z.infer<typeof legendsHuntSchema>;

export const legendYouSchema = z.object({
	/** The legend's banner is earned (hit before it fell, or it is you). */
	bannerEarned: z.boolean(),
	damage: z.number().int(),
	finalBlow: z.boolean(),
	/** Rank on the legend's damage board, or null without damage. */
	rank: z.number().int().nullable(),
	slot: z.number().int(),
	/** Contributor tier reached on this legend (XP paid when it falls or gets away). */
	tier: z.enum(LEGEND_TIER_IDS).nullable().optional(),
	/** The viewer's vote on this legend's modifier, or null. */
	vote: z.enum(LEGEND_MODIFIERS).nullable().optional(),
});

/** `GET /api/legends/me`: the viewer's damage and rewards. */
export const legendsMeSchema = z.object({
	/** One of the seven legends: "Legend of Titan" and the own banner. */
	isLegend: z.boolean(),
	legends: z.array(legendYouSchema),
	/** Helped beat all seven: the crest banner is earned. */
	slayer: z.boolean(),
});
export type LegendsMe = z.infer<typeof legendsMeSchema>;

/* --------------------------------- admin ---------------------------------- */

const httpsUrl = z
	.string()
	.trim()
	.max(500)
	.regex(/^https:\/\//u, "https URL");

/**
 * A weapon or cosmetic: plain name, and its TF2 item index for the plugin.
 * A cosmetic can carry the player's own look from their backpack: paint
 * (0xRRGGBB), style index and unusual effect (TF2 particle id); the plugin
 * puts them on the in-game legend (#860).
 */
export const legendItemSchema = z.object({
	defindex: z.number().int().min(0).max(100_000).nullable().default(null),
	name: z.string().trim().min(1).max(60),
	paint: z.number().int().min(0).max(0xff_ff_ff).nullable().optional(),
	style: z.number().int().min(0).max(16).nullable().optional(),
	unusual: z.number().int().min(1).max(100_000).nullable().optional(),
});
export type LegendItem = z.infer<typeof legendItemSchema>;

export const legendInputSchema = z.object({
	art: httpsUrl.nullable().default(null),
	className: z.enum(LEGEND_CLASSES).nullable(),
	cosmetics: z.array(legendItemSchema).max(3).default([]),
	maxHealth: z.number().int().min(LEGEND_POOL_MIN).max(LEGEND_POOL_MAX),
	name: z.string().trim().min(1).max(32),
	power: z.enum(LEGEND_POWERS).default("none"),
	/** The power in a sentence for the card. */
	powerText: z.string().trim().max(200).default(""),
	robotHealth: z
		.number()
		.int()
		.min(LEGEND_ROBOT_HEALTH_MIN)
		.max(LEGEND_ROBOT_HEALTH_MAX)
		.default(20_000),
	slot: z.number().int().min(1).max(LEGEND_COUNT),
	steamId: z.string().regex(/^7656\d{13}$/u, "SteamID64"),
	team: z.enum(LEGEND_TEAMS),
	/** Set to override the even spread from `launchAt`. */
	wakesAt: z.iso.datetime({ offset: true }).optional(),
	weapons: z.array(legendItemSchema).max(3).default([]),
});
export type LegendInput = z.infer<typeof legendInputSchema>;

/** `PUT /api/legends/admin/roster`: load (or replace, before launch) the seven. */
export const legendsRosterInputSchema = z
	.object({
		launchAt: z.iso.datetime({ offset: true }),
		legends: z.array(legendInputSchema).length(LEGEND_COUNT),
	})
	.refine(
		(v) =>
			new Set(v.legends.map((l) => l.slot)).size === LEGEND_COUNT &&
			new Set(v.legends.map((l) => l.steamId)).size === LEGEND_COUNT,
		{ message: "Slots 1-7 and seven different players" }
	);
export type LegendsRosterInput = z.infer<typeof legendsRosterInputSchema>;

/**
 * `PATCH /api/legends/admin/legends/:slot`: change one legend (an unknown
 * class, health). Spelled out without defaults, so a field left out is left
 * as it is (zod applies defaults inside optional fields).
 */
export const legendPatchSchema = z
	.object({
		art: httpsUrl.nullable(),
		className: z.enum(LEGEND_CLASSES).nullable(),
		cosmetics: z.array(legendItemSchema).max(3),
		maxHealth: z.number().int().min(LEGEND_POOL_MIN).max(LEGEND_POOL_MAX),
		name: z.string().trim().min(1).max(32),
		power: z.enum(LEGEND_POWERS),
		powerText: z.string().trim().max(200),
		robotHealth: z
			.number()
			.int()
			.min(LEGEND_ROBOT_HEALTH_MIN)
			.max(LEGEND_ROBOT_HEALTH_MAX),
		team: z.enum(LEGEND_TEAMS),
		wakesAt: z.iso.datetime({ offset: true }),
		weapons: z.array(legendItemSchema).max(3),
	})
	.partial()
	.refine((v) => Object.keys(v).length > 0, { message: "Nothing to change" });
export type LegendPatch = z.infer<typeof legendPatchSchema>;

export const legendSlotParamSchema = z.object({
	slot: z.coerce.number().int().min(1).max(LEGEND_COUNT),
});

/** The admin view: the public card plus what the plugin reads. */
export const legendAdminSchema = legendSchema.extend({
	cosmetics: z.array(legendItemSchema),
	powerKey: z.enum(LEGEND_POWERS),
	robotHealth: z.number().int(),
	steamId: z.string(),
	weaponItems: z.array(legendItemSchema),
});

export const legendsAdminSchema = z.object({
	endsAt: z.string().nullable(),
	launchAt: z.string().nullable(),
	legends: z.array(legendAdminSchema),
	season: z.number().int().nullable(),
});
export type LegendsAdmin = z.infer<typeof legendsAdminSchema>;
