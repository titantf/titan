// Economy domain: the snapshot section `limits` (#2943): what is left of a
// daily XP limit, so the game shows the XP that is paid and not the base
// amount. Re-exported by domains/economy.ts.
import { z } from "zod";
import { UnixSeconds } from "../../common";
import { defineSection } from "../../registry";

export const DayLimitsSectionSchema = z.object({
	/** Base milli-XP of `xp:missionCompleted` still paid today (UTC). */
	missionXpLeft: z.number().int().min(0),
	/** The next UTC midnight, unix seconds: from then on the limit is full again. */
	resetsAt: UnixSeconds,
});
export type DayLimitsSection = z.infer<typeof DayLimitsSectionSchema>;

export const dayLimitsSection = defineSection({
	description:
		"What is left of the daily XP limit for finished MvM missions (`xp:missionCompleted`, UTC day): `missionXpLeft` in base milli-XP, 0 when it is used up, and `resetsAt`, the next UTC midnight in unix seconds. A value past `resetsAt` is out of date: the limit is full again. Every mission award patches the hot paths.",
	domain: "economy",
	name: "limits",
	schema: DayLimitsSectionSchema,
	visibility: "private",
});
