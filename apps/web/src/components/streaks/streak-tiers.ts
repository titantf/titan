/**
 * Streak tiers, after vephius (github.com/jiaweing/vephius,
 * components/ui/avatar-with-indicators.tsx): nine tiers by days in a row,
 * each with its own fire colour, and three heights of fire inside a tier
 * (low, medium, high), plus "max" from 1000 days. Pure; unit-tested.
 */

export type StreakIntensity = "none" | "low" | "medium" | "high" | "max";

export interface StreakTier {
	/** Days, inclusive. `to` is null for the last tier. */
	from: number;
	/** Names the fire colour (`data-streak-tier` in streak-fire.css). */
	id: string;
	/** Shown in the tiers dialog. */
	label: string;
	/** Where low ends and medium ends inside the tier (inclusive upper days). */
	low: number;
	medium: number;
	/** Sample days for the tiers dialog: one per height. */
	samples: number[];
	to: number | null;
}

export const STREAK_TIERS: readonly StreakTier[] = [
	{
		from: 1,
		id: "none",
		label: "1 day",
		low: 1,
		medium: 1,
		samples: [1],
		to: 1,
	},
	{
		from: 2,
		id: "blue",
		label: "2 to 7 days",
		low: 3,
		medium: 5,
		samples: [3, 5, 7],
		to: 7,
	},
	{
		from: 8,
		id: "green",
		label: "8 to 14 days",
		low: 9,
		medium: 11,
		samples: [9, 11, 14],
		to: 14,
	},
	{
		from: 15,
		id: "yellow",
		label: "15 to 30 days",
		low: 19,
		medium: 24,
		samples: [18, 22, 28],
		to: 30,
	},
	{
		from: 31,
		id: "orange",
		label: "31 to 60 days",
		low: 39,
		medium: 49,
		samples: [35, 45, 55],
		to: 60,
	},
	{
		from: 61,
		id: "red",
		label: "61 to 120 days",
		low: 79,
		medium: 99,
		samples: [70, 90, 110],
		to: 120,
	},
	{
		from: 121,
		id: "pink",
		label: "121 to 360 days",
		low: 179,
		medium: 269,
		samples: [150, 220, 320],
		to: 360,
	},
	{
		from: 361,
		id: "purple",
		label: "361 to 720 days",
		low: 479,
		medium: 599,
		samples: [420, 540, 660],
		to: 720,
	},
	{
		from: 721,
		id: "white",
		label: "721 days and up",
		low: 799,
		medium: 899,
		samples: [760, 850, 950, 1500],
		to: null,
	},
];

/** The tier of a streak, or null for no streak (0 days). */
export function streakTier(days: number): StreakTier | null {
	if (!(days >= 1)) {
		return null;
	}
	const whole = Math.floor(days);
	return (
		STREAK_TIERS.find((tier) => tier.to === null || whole <= tier.to) ?? null
	);
}

/** How high the fire burns inside its tier. */
export function streakIntensity(days: number): StreakIntensity {
	const tier = streakTier(days);
	if (!tier || tier.id === "none") {
		return "none";
	}
	if (tier.to === null && days > 1000) {
		return "max";
	}
	if (days <= tier.low) {
		return "low";
	}
	return days <= tier.medium ? "medium" : "high";
}

/**
 * How the flame burns at each height: taller, faster and with more embers
 * as the streak grows (the fields are FlameLook's, flame-renderer.ts).
 */
const FLAME_LOOKS = {
	high: { height: 1.2, power: 1, sparks: 3, speed: 1.75 },
	low: { height: 0.7, power: 0.9, sparks: 0, speed: 1.2 },
	max: { height: 1.4, power: 1, sparks: 6, speed: 2.2 },
	medium: { height: 0.95, power: 0.95, sparks: 1, speed: 1.45 },
} as const;

/** The flame of a height, or null when there is no fire (0 or 1 day). */
export function streakFlame(intensity: StreakIntensity) {
	return intensity === "none" ? null : FLAME_LOOKS[intensity];
}

/** "1 day in a row", "12 days in a row". */
export const streakLabel = (days: number) =>
	`${days} day${days === 1 ? "" : "s"} in a row`;
