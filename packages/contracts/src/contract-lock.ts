/**
 * What a locked contract still asks for, one line per requirement. The words
 * are `needText` in ./contract-ranks; a lock without a count (a daily limit,
 * a season) has only the contract's `lockedReason`.
 */
import { z } from "zod";

import { CLASS_TIERS } from "./contract-time";

export const LockNeedSchema = z.object({
	/** A player level, or finished contracts of a rank (`job`: market). */
	by: z.enum([...CLASS_TIERS, "job", "level"]),
	have: z.number().int().min(0),
	need: z.number().int().min(1),
});
export type LockNeed = z.infer<typeof LockNeedSchema>;
