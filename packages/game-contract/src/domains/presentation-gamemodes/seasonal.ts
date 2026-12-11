// Seasonal content (§16): the legacy holiday calendar, Halloween bosses and
// the Slender Fortress / Rick May XP reasons. The `seasonal` server section
// and `seasonal.boss.defeated`.
import { z } from "zod";

import { keyedShape, SteamId64 } from "../../common";
import {
	defineEvent,
	defineServerSection,
	defineXpReasons,
} from "../../registry";

/** Boss kinds of `halloween_boss_killed` (1 HHH, 2 Monoculus, 3 Merasmus). */
export const SEASONAL_BOSSES = [
	"hhh",
	"monoculus",
	"merasmus",
	"other",
] as const;

/** Base XP per participant of a defeated boss (legacy titan/boss/function.sp: 300). */
export const SEASONAL_BOSS_XP = 300;
/** Boss rewards per player and wall-clock day (plausibility; legacy bosses spawn every 30–60 min). */
export const SEASONAL_BOSS_REWARDS_PER_DAY = 48;

/** Holidays of the legacy calendar (titan/stock/event.sp), in `TitanEvent` order. */
export const HOLIDAYS = [
	"lunar",
	"valentines",
	"aprilFools",
	"aprilFoolsPhase1",
	"rickMay",
	"birthday",
	"halloween",
	"halloweenPhase1",
	"christmas",
	"christmasPhase1",
	"christmasPhase2",
] as const;
export type Holiday = (typeof HOLIDAYS)[number];

/**
 * Legacy holiday calendar (titan/stock/event.sp g_bIsEventActive) for a UTC
 * date. The legacy forced-holiday override (`sm_fh`) stays plugin-local.
 */
export function activeHolidays(date: Date): Record<Holiday, boolean> {
	const m = date.getUTCMonth() + 1;
	const d = date.getUTCDate();
	return {
		aprilFools: m === 4 && d <= 8,
		aprilFoolsPhase1: m === 4 && d === 1,
		birthday: m === 8,
		christmas: (m === 11 && d >= 25) || m === 12 || (m === 1 && d <= 5),
		christmasPhase1: m === 12 && d >= 1 && d <= 9,
		christmasPhase2: (m === 12 && d >= 10) || (m === 1 && d <= 5),
		halloween: m === 10 || (m === 11 && d <= 7),
		halloweenPhase1: m === 10 && d <= 3,
		lunar: (m === 1 && d >= 21) || m === 2,
		rickMay: (m === 4 && d >= 8) || m === 5,
		valentines: m === 2 && d >= 10 && d <= 24,
	};
}

/* -------------------------------- XP reasons -------------------------------- */

/** Base XP per award (legacy titan/event.sp Client_AddXP calls). */
export const SEASONAL_XP_BASE = {
	/** SF2: escaped (50 XP, RED only). */
	escaped: 50,
	/** SF2: a page was collected (20 XP to every RED player). */
	pageCollected: 20,
	/** Rick May: paid tribute at a soldier statue (0.1 XP, 3 s cooldown). */
	tribute: 0.1,
} as const;

export const SEASONAL_XP_REASONS = defineXpReasons(
	"presentation-gamemodes",
	SEASONAL_XP_BASE,
	{
		escaped: {
			description: "Slender Fortress: escaped as RED.",
			perDay: 60,
			perMinute: 1,
		},
		pageCollected: {
			// "≤ 8 pages per 10 min" (§9.3) with a two-page burst.
			description: "Slender Fortress: a page was collected (every RED player).",
			perDay: 400,
			perMinute: 2,
		},
		tribute: {
			baseNote: " (100 milli-XP)",
			description: "Rick May: paid tribute (taunt) at a soldier statue.",
			perDay: 2000,
			perMinute: 20,
		},
	}
);

/* -------------------------------- sections --------------------------------- */

export const SeasonalServerSectionSchema = z.object({
	active: z.object(keyedShape(HOLIDAYS, z.boolean())),
	bossXp: z.number().int(),
	date: z.string(),
});
export type SeasonalServerSection = z.infer<typeof SeasonalServerSectionSchema>;

export const seasonalServerSection = defineServerSection({
	description:
		"Holiday calendar in force (UTC day): which seasonal events are active, and the boss XP shown in game.",
	domain: "presentation-gamemodes",
	name: "seasonal",
	schema: SeasonalServerSectionSchema,
});

/* ---------------------------------- events --------------------------------- */

export const seasonalBossDefeated = defineEvent({
	class: "value",
	description:
		"A Halloween boss (HHH, Monoculus, Merasmus) was defeated: every present participant gets the boss XP through the reward kernel (boosts server-side), capped per player and day.",
	domain: "presentation-gamemodes",
	emitters: ["titan-seasonal"],
	limits: { perServerPerMinute: 3 },
	payload: z.object({
		boss: z.enum(SEASONAL_BOSSES),
		participants: z.array(SteamId64).min(1).max(101),
	}),
	referencedPlayers: (p) => p.participants,
	result: z.object({
		capped: z.array(z.string()),
		rewarded: z.array(z.string()),
		xp: z.number().int(),
	}),
	serverScoped: true,
	type: "seasonal.boss.defeated",
});
