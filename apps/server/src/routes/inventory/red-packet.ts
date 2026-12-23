// Lunar New Year red packets (#187): during the festival every player with
// enough play takes one free Red Packet a year (services/inventory/
// red-packet.ts). The claim row and the copy are written in one transaction
// under a unique index, so a repeated or concurrent claim grants nothing; the
// Idempotency-Key replays the first answer to a retry of the same click.
// Opening the packet is the inventory's ordinary Use.
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireUser } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	claimRedPacket,
	redPacketState,
} from "../../services/inventory/red-packet";
import { itemActionLimit, me } from "./shared";

export const redPacketRoutes = new Hono<AppEnv>()
	.get(
		"/red-packet",
		describe({
			description:
				"`packetId` is an unopened Red Packet in your inventory once you took this year's, or null.",
			response: z.object({
				claimed: z.boolean(),
				eligible: z.boolean(),
				packetId: z.string().nullable(),
				year: z.number().int().nullable(),
			}),
			summary:
				"Whether you took this Lunar New Year's red packet and can take one",
			tags: ["inventory"],
		}),
		requireUser,
		async (c) => c.json(await redPacketState(me(c)))
	)
	.post(
		"/red-packet",
		describe({
			description:
				"Gives the signed-in player this Lunar New Year's free Red Packet, once per player and year, during the festival and after 5 hours of play.",
			errors: [
				{ code: "RED_PACKET_BANNED", status: 403 },
				{ code: "RED_PACKET_MISSING", status: 404 },
				{ code: "RED_PACKET_CLAIMED", status: 409 },
				{ code: "RED_PACKET_CLOSED", status: 409 },
				{ code: "RED_PACKET_NEED_PLAY", status: 409 },
			],
			response: z.object({ year: z.number().int() }),
			summary: "Take your Lunar New Year red packet",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		async (c) => c.json(await claimRedPacket(me(c)))
	);
