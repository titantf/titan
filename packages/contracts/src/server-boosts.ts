// Server boosts (titantf/titan#429): an active Titan+ member has 2 boosts to
// put on servers. They add up to a level of the server (#6311) with extra XP for
// 48 hours, counted from the newest, and more perks. The numbers and types:
// ./server-boosts-rules.
//
// GET  /api/servers/boosts              -> ServerBoostList (public)
// GET  /api/servers/boosts/me           -> MyServerBoosts
// PUT  /api/servers/boosts/slots/:slot  { serverId } -> MyServerBoosts
//                                       (null takes the boost off its server)
// POST /api/servers/boosts/:id/remove   { reason } -> { ok: true } (staff)
import { z } from "zod";

import { SERVER_BOOST_SLOTS } from "./server-boosts-rules";

export * from "./server-boosts-rules";

const id = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/** The boost in the address: "1" or "2". */
export const serverBoostSlotSchema = z.object({
	slot: z.coerce.number().int().min(1).max(SERVER_BOOST_SLOTS),
});

/** The state asked for, not a step: sending it twice changes nothing more. */
export const setServerBoostSchema = z.object({ serverId: id.nullable() });
export type SetServerBoostInput = z.infer<typeof setServerBoostSchema>;

const playerSchema = z.looseObject({
	avatar: z.string(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
});

export const serverBoostListSchema = z.object({
	servers: z.array(
		z.object({
			boosts: z.array(
				z.object({
					id: z.string(),
					placedAt: z.string(),
					player: playerSchema,
				})
			),
			level: z.number().int().min(0).max(3),
			map: z.string(),
			mode: z.enum(["dodgeball", "idle", "play"]),
			name: z.string(),
			players: z.number().int().nullable(),
			region: z.string(),
			serverId: z.string(),
			slots: z.number().int(),
			xpEndsAt: z.string().nullable(),
		})
	),
	statusKnown: z.boolean(),
});

const boostServer = z.object({
	id: z.string(),
	name: z.string(),
	online: z.boolean(),
	region: z.string(),
});

export const myServerBoostsSchema = z.object({
	boosts: z.array(
		z.object({
			freeAt: z.string().nullable(),
			placedAt: z.string().nullable(),
			server: boostServer.nullable(),
			slot: z.number().int(),
		})
	),
	plus: z.boolean(),
	servers: z.array(boostServer),
});
