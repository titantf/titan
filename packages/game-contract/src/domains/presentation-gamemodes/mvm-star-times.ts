// `GET /api/game/v1/mvm/star-times` (#1483): the star times of a mission, read
// by titan-mvm before the mission starts and for the run timer.
import { z } from "zod";

import { MvmMapName, MvmPopfile, MvmStarTimesSchema } from "./mvm";

export const MvmStarTimesQuery = z.object({
	map: MvmMapName,
	popfile: MvmPopfile.default(""),
	/** Players on the defending team. */
	teamSize: z.coerce.number().int().min(1).max(100),
	/** Waves of the mission: the star times come from them until enough clears are recorded. */
	waves: z.coerce.number().int().min(1).max(100),
	x1000: z.enum(["0", "1"]).default("0"),
});
export type MvmStarTimesQuery = z.infer<typeof MvmStarTimesQuery>;

export const MvmStarTimesResponseSchema = z.object({
	/** Recorded ranked clears the times come from, 0 while there are too few. */
	clears: z.number().int(),
	times: MvmStarTimesSchema,
});
export type MvmStarTimesResponse = z.infer<typeof MvmStarTimesResponseSchema>;
