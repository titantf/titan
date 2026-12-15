// Defeat the 7 Legends: the season event of Return of the Legends. Seven
// legend bosses wake one by one through the season; each has one health pool
// shared by every game server. Mounted at /api/legends (routes/legends.ts),
// behind the `legendsHunt` flag (off by default).
//
// The roster (who the legends are) is data, never code: an admin loads it
// with PUT /api/legends/admin/roster from a private file. Nothing here names
// a player.
//
// It is a community boss fight: everything players do on any titan server
// deals damage to the legend at the front (legends-damage.ts has the table).
import { z } from "zod";

export * from "./flair-legends";
export * from "./legends-damage";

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
	"barrage",
	"arrowVolley",
	"revengeCrits",
	"cloak",
	"kritzkrieg",
	"brawl",
	"mimic",
] as const;
export type LegendPower = (typeof LEGEND_POWERS)[number];

/** Share of the pool a legend heals when a server loses a wave to it. */
export const LEGEND_HEAL_SHARE = 0.02;
/** Most damage one hit may score (titan-seasonal/boss.sp MAX_BOSS_DAMAGE). */
export const LEGEND_MAX_HIT = 150;
/** Players listed on a legend's card. */
export const LEGEND_TOP_COUNT = 10;
/** The last legend wakes at least this many days before the season ends. */
export const LEGEND_LAST_WAKE_DAYS_BEFORE_END = 5;
/** Robot health bounds on one server (the local bar of one spawn). */
export const LEGEND_ROBOT_HEALTH_MIN = 1000;
export const LEGEND_ROBOT_HEALTH_MAX = 200_000;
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
	return now.getTime() >= legend.wakesAt.getTime() ? "awake" : "asleep";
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

/** `GET /api/legends`: the hunt (cached a few seconds). */
export const legendsHuntSchema = z.object({
	/** Every legend is beaten: the crest flies. */
	allBeaten: z.boolean(),
	/** End of the season (the hunt ends with it). */
	endsAt: z.string(),
	legends: z.array(legendSchema),
	/** True: the hunt is on (the route 404s while the flag is off). */
	open: z.boolean(),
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

/** A weapon or cosmetic: plain name, and its TF2 item index for the plugin. */
export const legendItemSchema = z.object({
	defindex: z.number().int().min(0).max(100_000).nullable().default(null),
	name: z.string().trim().min(1).max(60),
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
	/** The `legendsHunt` flag (the public read 404s while it is off). */
	flagOn: z.boolean(),
	launchAt: z.string().nullable(),
	legends: z.array(legendAdminSchema),
	season: z.number().int().nullable(),
});
export type LegendsAdmin = z.infer<typeof legendsAdminSchema>;
