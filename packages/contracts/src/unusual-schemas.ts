// The response schema of an Unusual effect (./unusual-effects.ts, #1449).
import { z } from "zod";

export const unusualEffectSchema = z.object({
	id: z.number(),
	name: z.string(),
});
