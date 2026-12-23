// A player's role levels in the admin portal (#1431): what titan.tf counted,
// what staff set by hand and the level that comes out of the two
// (./role-levels.ts). Staff only: the reason and who set it are never public.
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import { staffRefSchema } from "./creator";
import { LEVEL_ROLES, ROLE_LEVEL_MAX } from "./role-levels";

export const roleLevelParamSchema = z.object({ role: z.enum(LEVEL_ROLES) });

/** PUT /api/admin/users/:id/levels/:role */
export const roleLevelInputSchema = staffReasonSchema.extend({
	level: z.number().int().min(1).max(ROLE_LEVEL_MAX),
});
export type RoleLevelInput = z.infer<typeof roleLevelInputSchema>;

export const adminRoleLevelSchema = z.object({
	/** The level staff set, null when none is. */
	byHand: z
		.object({
			level: z.number().int(),
			reason: z.string(),
			setAt: z.string(),
			setBy: staffRefSchema,
		})
		.nullable(),
	/** The level the automatic count reaches, 0 for none. */
	counted: z.number().int(),
	/** The level the player has: the higher of the two, 0 for none. */
	level: z.number().int(),
	role: z.enum(LEVEL_ROLES),
});
export type AdminRoleLevel = z.infer<typeof adminRoleLevelSchema>;

export const adminRoleLevelsSchema = z.object({
	roles: z.array(adminRoleLevelSchema),
});
export type AdminRoleLevels = z.infer<typeof adminRoleLevelsSchema>;
