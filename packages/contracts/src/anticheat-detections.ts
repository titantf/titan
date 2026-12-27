// What the anti-cheat (StAC) saw a player do (#2911), for staff only: no
// notification, no public page and no route of the player's own.
//
// Shared by the API (/api/admin/users/:id/anticheat-detections) and the staff
// console.
import { z } from "zod";

export const anticheatDetectionSchema = z.object({
	/** One player on one server, until 6 hours pass without a detection. */
	firstAt: z.string(),
	id: z.string(),
	/** Most frequent first. */
	kinds: z.array(
		z.object({
			count: z.number().int(),
			label: z.string(),
			/** Of `count`: while the player's connection was bad. */
			lagging: z.number().int(),
		})
	),
	lastAt: z.string(),
	/** Their name in the game then. */
	name: z.string(),
	server: z.string(),
});
export type AnticheatDetectionView = z.infer<typeof anticheatDetectionSchema>;

/** GET /api/admin/users/:id/anticheat-detections, newest first. */
export const anticheatDetectionsResponse = z.object({
	items: z.array(anticheatDetectionSchema),
});
export type AnticheatDetectionsList = z.infer<
	typeof anticheatDetectionsResponse
>;
