// MvM mission ratings (#1483): 1 to 5 stars for the time of a finished mission,
// a grade for the credits picked up, and the bonus XP both pay. Every number of
// the rating is in MVM_RATING; the functions below only apply it. The stars
// and the grade are given by the server (`mvm.mission.complete`); the plugin
// mirrors the grade limits for its chat line per wave (titan-mvm/rating-pure.sp).

/** Credit grades, best first. The limits are TF2's own (see `gradeFrom`). */
export const MVM_CREDIT_GRADES = ["A+", "A", "B", "C", "D", "F"] as const;
export type MvmCreditGrade = (typeof MVM_CREDIT_GRADES)[number];

export const MVM_RATING = {
	/** Recorded ranked clears a mission needs before its star times come from them. */
	clearsNeeded: 10,
	/** XP bonus of the credit grade, a share of the mission's normal XP. */
	creditBonus: { A: 0.15, "A+": 0.25, B: 0.05, C: 0, D: 0, F: 0 },
	/** The most of a star time taken off in one day. */
	dailyStep: 0.05,
	/**
	 * With too few clears: seconds per wave for 5, 4, 3 and 2 stars, breaks
	 * included. Easier than the star times of Renown's missions, which work out
	 * at about 3 minutes of fighting per wave for a full team.
	 */
	fallbackPace: [360, 450, 540, 720],
	/**
	 * The share of the credits dropped that must be picked up for each grade: the
	 * limits of TF2's own end-of-wave and victory screens
	 * (`RatingScoreUpdate`, tf_hud_mann_vs_machine_status.cpp and _victory.cpp).
	 */
	gradeFrom: { A: 0.9, "A+": 1, B: 0.8, C: 0.7, D: 0.6, F: 0 },
	/** The share of the mission's waves a player must have been in for the bonus. */
	minWaveShare: 0.5,
	/** Bonuses a player gets per UTC day, the daily limit of `missionCompleted`. */
	paidPerDay: 8,
	/** The share of recorded clears, fastest first, that gets 5, 4, 3 and 2 stars (%). */
	percentiles: [40, 60, 80, 95],
	/** XP bonus of the stars, a share of the mission's normal XP. */
	starBonus: { 1: 0, 2: 0.1, 3: 0.2, 4: 0.35, 5: 0.5 },
} as const satisfies {
	creditBonus: Record<MvmCreditGrade, number>;
	gradeFrom: Record<MvmCreditGrade, number>;
	starBonus: Record<number, number>;
	[key: string]: unknown;
};

export type MvmStars = keyof typeof MVM_RATING.starBonus;

/** The slowest seconds that still get 5, 4, 3 and 2 stars, in that order. */
export type MvmStarTimes = [number, number, number, number];

const perStar = (of: (index: 0 | 1 | 2 | 3) => number): MvmStarTimes => [
	of(0),
	of(1),
	of(2),
	of(3),
];

/** The star times of a mission with too few recorded clears. */
export function fallbackStarTimes(waves: number): MvmStarTimes {
	return perStar((i) => MVM_RATING.fallbackPace[i] * Math.max(1, waves));
}

/**
 * The star times the recorded clears (seconds) ask for, or null when there are
 * too few: the time of the last clear inside each share, fastest first.
 */
export function clearedStarTimes(
	clears: readonly number[]
): MvmStarTimes | null {
	if (clears.length < MVM_RATING.clearsNeeded) {
		return null;
	}
	const sorted = [...clears].sort((a, b) => a - b);
	return perStar((i) => {
		const inside = Math.ceil((sorted.length * MVM_RATING.percentiles[i]) / 100);
		return sorted[inside - 1] ?? 0;
	});
}

/** One day's change: easier times count at once, stricter ones in small steps. */
export function stepStarTimes(
	before: MvmStarTimes,
	target: MvmStarTimes
): MvmStarTimes {
	return perStar((i) =>
		Math.max(target[i], Math.floor(before[i] * (1 - MVM_RATING.dailyStep)))
	);
}

/** The stars of a finished mission: any clear gets at least one. */
export function mvmStars(seconds: number, times: MvmStarTimes): MvmStars {
	if (seconds <= times[0]) {
		return 5;
	}
	if (seconds <= times[1]) {
		return 4;
	}
	if (seconds <= times[2]) {
		return 3;
	}
	return seconds <= times[3] ? 2 : 1;
}

/** The grade for the credits picked up, or null when the robots dropped none. */
export function mvmCreditGrade(
	acquired: number,
	dropped: number
): MvmCreditGrade | null {
	if (dropped <= 0) {
		return null;
	}
	// More than what dropped (given credits) never counts, as in TF2.
	const share = Math.max(0, Math.min(acquired, dropped)) / dropped;
	return MVM_CREDIT_GRADES.find((g) => share >= MVM_RATING.gradeFrom[g]) ?? "F";
}

/** The XP bonus of a rating, a share of the mission's normal XP (0 to 0.75). */
export function mvmBonusShare(
	stars: MvmStars,
	grade: MvmCreditGrade | null
): number {
	return (
		MVM_RATING.starBonus[stars] + (grade ? MVM_RATING.creditBonus[grade] : 0)
	);
}
