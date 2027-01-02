// Pet expeditions under /api/pets (#3612). ./index.ts mounts this before
// ./pets, whose /:id would take these paths.
import {
	callBackExpeditionResponseSchema,
	collectExpeditionResponseSchema,
	expeditionsResponseSchema,
	sendPetsRequestSchema,
	sendPetsResponseSchema,
} from "@hype/contracts/pets/expeditions-schemas";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { sendAgain } from "../services/inventory/pets/expedition-again";
import { myExpeditions } from "../services/inventory/pets/expedition-views";
import {
	callBackTrip,
	collectTrip,
	sendPets,
} from "../services/inventory/pets/expeditions";
import { idParam, itemActionLimit, me } from "./inventory/shared";

const ITEM_NOT_FOUND = { code: "ITEM_NOT_FOUND", status: 404 };
const COLLECTED = {
	code: "EXPEDITION_COLLECTED",
	description: "It was collected or called back already",
	status: 409,
};

const SEND_ERRORS = [
	ITEM_NOT_FOUND,
	{ code: "BABY", status: 409 },
	{ code: "EXPEDITION_BUSY", status: 409 },
	{
		code: "EXPEDITION_CLOSED",
		description: "A map of another day",
		status: 409,
	},
	{ code: "PET_IN_TRADE", status: 409 },
	{
		code: "TOO_HUNGRY",
		description: "A pet does not have the food for the whole trip",
		status: 409,
	},
];

const readLimit = rateLimit({
	key: "pets.expeditions-read",
	max: 240,
	windowMs: 60_000,
});

export const petsExpeditionsRoutes = new Hono<AppEnv>()
	.get(
		"/expeditions",
		describe({
			description:
				"Your pets that are out on a map, and the last trips you collected. `result` is null until the pets are back; `events` is what happened so far.",
			response: expeditionsResponseSchema,
			summary: "Your pet expeditions",
			tags: ["inventory"],
		}),
		requireUser,
		readLimit,
		async (c) => c.json(await myExpeditions(me(c).userId))
	)
	.post(
		"/expeditions",
		describe({
			description:
				"Send up to three of your pets to a map. They are away until you collect the trip: they can't be worn, traded, sold, bred or released. Two trips at a time. Three maps are open for one UTC day. Each minute you play on the map takes a minute off the trip, up to half of it.",
			errors: SEND_ERRORS,
			response: sendPetsResponseSchema,
			summary: "Send pets on an expedition",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("json", sendPetsRequestSchema),
		async (c) => c.json(await sendPets(me(c), c.req.valid("json")))
	)
	.post(
		"/expeditions/:id/again",
		describe({
			description:
				"Send the pets of a trip you collected to the same map for as long as before.",
			errors: [
				...SEND_ERRORS,
				{
					code: "EXPEDITION_NOT_COLLECTED",
					description: "Collect this trip first",
					status: 409,
				},
				{
					code: "TEAM_CHANGED",
					description: "Not all of its pets are in your inventory",
					status: 409,
				},
			],
			response: sendPetsResponseSchema,
			summary: "Send the same pets again",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await sendAgain(me(c), c.req.valid("param").id))
	)
	.post(
		"/expeditions/:id/collect",
		describe({
			description:
				"Take what the pets found; they are yours to use again. A trip pays once.",
			errors: [
				ITEM_NOT_FOUND,
				COLLECTED,
				{ code: "EXPEDITION_NOT_BACK", status: 409 },
			],
			response: collectExpeditionResponseSchema,
			summary: "Collect an expedition",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await collectTrip(me(c), c.req.valid("param").id))
	)
	.post(
		"/expeditions/:id/call-back",
		describe({
			description:
				"Bring the pets home before the trip is over. They find nothing, and the food they ate is gone.",
			errors: [
				ITEM_NOT_FOUND,
				COLLECTED,
				{
					code: "EXPEDITION_BACK",
					description: "They are back already: collect the trip",
					status: 409,
				},
			],
			response: callBackExpeditionResponseSchema,
			summary: "Call pets back early",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await callBackTrip(me(c), c.req.valid("param").id))
	);
