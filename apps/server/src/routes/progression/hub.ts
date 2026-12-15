// Work package: progression, the contracts hub (the /contracts page): one
// read of every job, side contract, class contract and quest of the player,
// and the actions that before existed only in game. Every action answers with
// the hub after the change, so the page never shows a guess.
//
//   GET  /                         the hub (visitors: the job board only)
//   POST /contracts/:id/claim      claim a finished run (`contracts.turnIn`)
//   POST /contracts/:id/drop       drop the running contract (`contracts.abandon`)
//   PUT  /quests/:id/pin           pin or unpin an active quest (`quests.pin`)
//   POST /quests/:id/report        report an active quest (`quests.report`)
//   POST /challenges/:id/start     start (or resume) a challenge pack
//   POST /challenges/:id/drop      drop a challenge pack (progress is kept)
//
// The challenge pack actions are not behind the `challenges` flag: the packs
// live on this page now, the flag only gates the old /challenges page.
import {
	ContractsHubSchema,
	HubClaimResultSchema,
	HubDropResultSchema,
	HubPackResultSchema,
	HubResultSchema,
	questPinBodySchema,
	questReportBodySchema,
} from "@hype/contracts/contracts-hub";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { buildHub } from "../../services/progression/hub/hub";
import {
	claimContract,
	dropContract,
	pinHubQuest,
	reportHubQuest,
} from "../../services/progression/hub/hub-actions";
import { dropPack, startPack } from "../../services/progression/hub/hub-packs";

const TAGS = ["progression"];
const idParam = z.object({ id: objectId });

const errors = (...codes: [number, string, string][]) =>
	codes.map(([status, code, description]) => ({ code, description, status }));

export const hubRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"Every contract run (open and the 20 most recent) and active quest of the signed-in player, the live job board (offered, or locked with the reason), the server clock, the side contract count and the quest drop timer. Visitors get the board only.",
			response: ContractsHubSchema,
			summary: "Contracts hub",
			tags: TAGS,
		}),
		async (c) => c.json(await buildHub(c.get("user")?.id ?? null))
	)
	.post(
		"/contracts/:id/claim",
		describe({
			errors: errors(
				[409, "NOT_COMPLETE", "Not a finished, unclaimed run of yours"],
				[404, "PROFILE_NOT_FOUND", "No game profile"]
			),
			response: HubClaimResultSchema,
			summary: "Claim the rewards of a finished contract",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.claim", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await claimContract(user.id, c.req.valid("param").id);
			return c.json({ ...result, hub: await buildHub(user.id) });
		}
	)
	.post(
		"/contracts/:id/drop",
		describe({
			errors: errors(
				[409, "NOT_ACTIVE", "Not a running contract of yours"],
				[409, "INSUFFICIENT_FUNDS", "Not enough credits for the drop fee"],
				[404, "PROFILE_NOT_FOUND", "No game profile"]
			),
			response: HubDropResultSchema,
			summary: "Drop the running contract (charges the drop fee)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.drop", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await dropContract(user.id, c.req.valid("param").id);
			return c.json({ ...result, hub: await buildHub(user.id) });
		}
	)
	.put(
		"/quests/:id/pin",
		describe({
			errors: errors([404, "NOT_FOUND", "Not one of your active quests"]),
			response: HubResultSchema,
			summary: "Pin or unpin an active quest",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.pin", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", questPinBodySchema),
		async (c) => {
			const user = currentUser(c);
			await pinHubQuest(
				user.id,
				c.req.valid("param").id,
				c.req.valid("json").pinned
			);
			return c.json({ hub: await buildHub(user.id) });
		}
	)
	.post(
		"/quests/:id/report",
		describe({
			errors: errors(
				[404, "NOT_FOUND", "Not one of your active quests"],
				[409, "ALREADY_REPORTED", "You already reported this quest"]
			),
			response: HubResultSchema,
			summary: "Report a problem with an active quest",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.report", max: 3, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", questReportBodySchema),
		async (c) => {
			const user = currentUser(c);
			await reportHubQuest(
				user.id,
				c.req.valid("param").id,
				c.req.valid("json")
			);
			return c.json({ hub: await buildHub(user.id) });
		}
	)
	.post(
		"/challenges/:id/start",
		describe({
			errors: errors(
				[404, "SET_UNAVAILABLE", "No live pack with this id"],
				[409, "ALREADY_ACCEPTED", "The pack is already running"],
				[409, "LIMIT_EXCEEDED", "Over the 60 active challenges"],
				[403, "REQUIREMENTS_UNMET", "Another pack must be finished first"],
				[404, "PROFILE_NOT_FOUND", "No game profile"]
			),
			response: HubPackResultSchema,
			summary: "Start a challenge pack, or resume a dropped one",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await startPack(user.id, c.req.valid("param").id);
			return c.json({
				hub: await buildHub(user.id),
				name: result.setName,
				status: result.status,
			});
		}
	)
	.post(
		"/challenges/:id/drop",
		describe({
			errors: errors(
				[409, "NOT_ACCEPTED", "The pack is not running"],
				[409, "ALREADY_DISABLED", "The pack is already dropped"],
				[409, "ALREADY_COMPLETED", "The pack is finished"]
			),
			response: HubPackResultSchema,
			summary: "Drop a challenge pack (progress is kept)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await dropPack(user.id, c.req.valid("param").id);
			return c.json({
				hub: await buildHub(user.id),
				name: result.setName,
				status: result.status,
			});
		}
	);
