// Poll limits without zod, for client bundles. One set of rules for the polls
// of forum threads and of activity posts (#354).

/** Poll option bounds (legacy form: 2..10 options). */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;

export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 200;

/** How long a poll can stay open, in seconds; 0 = it never ends. */
export const POLL_DURATION_OPTIONS: { label: string; value: number }[] = [
	{ label: "Forever", value: 0 },
	{ label: "1 minute", value: 60 },
	{ label: "2 minutes", value: 120 },
	{ label: "5 minutes", value: 300 },
	{ label: "10 minutes", value: 600 },
	{ label: "15 minutes", value: 900 },
	{ label: "30 minutes", value: 1800 },
	{ label: "45 minutes", value: 2700 },
	{ label: "1 hour", value: 3600 },
	{ label: "2 hours", value: 7200 },
	{ label: "3 hours", value: 10_800 },
	{ label: "4 hours", value: 14_400 },
	{ label: "5 hours", value: 18_000 },
	{ label: "6 hours", value: 21_600 },
	{ label: "12 hours", value: 43_200 },
	{ label: "1 day", value: 86_400 },
	{ label: "2 days", value: 172_800 },
	{ label: "3 days", value: 259_200 },
	{ label: "4 days", value: 345_600 },
	{ label: "5 days", value: 432_000 },
	{ label: "6 days", value: 518_400 },
	{ label: "1 week", value: 604_800 },
	{ label: "2 weeks", value: 1_209_600 },
	{ label: "3 weeks", value: 1_814_400 },
	{ label: "1 month", value: 2_629_743 },
	{ label: "2 months", value: 5_259_487 },
	{ label: "3 months", value: 7_889_231 },
	{ label: "4 months", value: 10_518_975 },
	{ label: "5 months", value: 13_148_719 },
	{ label: "6 months", value: 15_778_463 },
	{ label: "7 months", value: 18_408_206 },
	{ label: "8 months", value: 21_037_950 },
	{ label: "9 months", value: 23_667_694 },
	{ label: "10 months", value: 26_297_438 },
	{ label: "11 months", value: 28_927_182 },
	{ label: "1 year", value: 31_556_926 },
	{ label: "2 years", value: 63_113_851 },
	{ label: "3 years", value: 94_670_777 },
	{ label: "4 years", value: 126_227_704 },
	{ label: "5 years", value: 157_784_630 },
	{ label: "10 years", value: 315_569_260 },
];

/** The lengths a new poll may have. */
export const POLL_DURATIONS: readonly number[] = POLL_DURATION_OPTIONS.map(
	(option) => option.value
);

/** Whether two filled options have the same words: nobody could tell them apart. */
export function hasSameOptions(options: readonly string[]): boolean {
	const filled = options.map((option) => option.trim()).filter(Boolean);
	return new Set(filled).size < filled.length;
}

export const SAME_OPTIONS_MESSAGE = "Two options are the same. Change one.";
