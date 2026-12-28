// Work package: progression, the contracts hub (the /contracts page): one
// read of every job, side contract, class contract and quest of the player,
// and the actions that before existed only in game. Every action answers with
// the hub after the change, so the page never shows a guess.
//
//   GET  /                         the hub (visitors: the job board only),
//                                  filtered and sorted by the query (`?kind=job&sort=reward`)
//   PUT  /view                     remember the filters and sort of the page
//   POST /contracts/:id/take       take a contract off the board (`contracts.accept`)
//   POST /contracts/:id/claim      claim a finished run (`contracts.turnIn`)
//   POST /contracts/claim-jobs     claim many finished runs as one saved job (#1721)
//   POST /contracts/:id/drop       drop the running contract (`contracts.abandon`)
//   PUT  /contracts/:id/pin        pin (track) or unpin an open contract run
//   PUT  /quests/:id/pin           pin or unpin an active quest (`quests.pin`)
//   POST /quests/:id/report        report an active quest (`quests.report`)
//   POST /challenges/:id/start     start (or resume) a challenge pack
//   POST /challenges/:id/drop      drop a challenge pack (progress is kept)
//
// The challenge pack actions are not behind the `challenges` flag: the packs
// live on this page now, the flag only gates the old /challenges page.
import { bulkJobStartSchema } from "@hype/contracts/bulk-jobs-schemas";
import { HubTakeBodySchema } from "@hype/contracts/contract-entry-fee";
import {
	ContractsHubSchema,
	HubClaimResultSchema,
	HubDropResultSchema,
	HubPackResultSchema,
	HubResultSchema,
	HubTakeResultSchema,
	questPinBodySchema,
	questReportBodySchema,
} from "@hype/contracts/contracts-hub";
import { HUB_FACETS, HUB_SORTS } from "@hype/contracts/contracts-hub-view";
import {
	HubQuerySchema,
	HubViewSchema,
} from "@hype/contracts/contracts-hub-view-schema";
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
import { startContractsJob } from "../../services/bulk-jobs/start";
import { buildHub } from "../../services/progression/hub/hub";
import {
	claimContract,
	dropContract,
	pinHubContract,
	pinHubQuest,
	reportHubQuest,
	takeContract,
} from "../../services/progression/hub/hub-actions";
import { dropPack, startPack } from "../../services/progression/hub/hub-packs";
import {
	requestedView,
	saveView,
	withView,
} from "../../services/progression/hub/hub-view";

const TAGS = ["progression"];
const idParam = z.object({ id: objectId });

/**
 * Every action answers with the whole hub, which passes the usual 512 KB of a
 * stored answer when many challenge packs are live. Without this a player whose
 * answer was lost gets an error on the retry, although the action worked.
 */
const HUB_MAX_STORED = 2 * 1024 * 1024;
const once = idempotent({ maxStoredBytes: HUB_MAX_STORED });

/** Most runs one "Claim all" takes; no player holds that many. */
const CLAIM_ALL_MAX = 200;

const errors = (...codes: [number, string, string][]) =>
	codes.map(([status, code, description]) => ({ code, description, status }));

export const hubRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description: `Every contract run (open and the 20 most recent) and active daily contract of the signed-in player, the live Contract market (offered, or locked with the reason), the server clock, the side contract count and the daily contract drop timer. Visitors get the market only. Filters are comma lists in the query (${HUB_FACETS.join(", ")}; OR inside one, AND across them), \`q\` searches the text and \`sort\` is one of ${HUB_SORTS.join(", ")}. \`status\` defaults to new,active,ready (\`any\` for all). \`use=saved\` applies the view saved with PUT /view instead. \`view\` in the answer holds the matching ids in order and the count of every filter value; \`contracts\` always holds them all.`,
			query: HubQuerySchema,
			response: ContractsHubSchema,
			summary: "Contracts hub",
			tags: TAGS,
		}),
		async (c) => {
			const userId = c.get("user")?.id ?? null;
			const [view, hub] = await Promise.all([
				requestedView(userId, c.req.query()),
				buildHub(userId),
			]);
			return c.json(withView(hub, view));
		}
	)
	.put(
		"/view",
		describe({
			description:
				"Remember the filters and sort of the contracts page for the signed-in player. `GET /?use=saved` answers with them. The answer is the view as stored (lists cleaned and in a fixed order).",
			errors: errors([400, "VALIDATION_ERROR", "Not a hub view"]),
			response: HubViewSchema,
			summary: "Save your contracts filters",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.view", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("json", HubViewSchema),
		async (c) => c.json(await saveView(currentUser(c).id, c.req.valid("json")))
	)
	.post(
		"/contracts/:id/take",
		describe({
			description:
				"Take a market contract, side contract or class contract off the market (`:id` is the contract id of an offered card), with the gates of the in-game accept: one open contract at a time, level, rank and the side contract cap. First come, first served: each copy on the market goes to one player. A contract with an entry fee (`entryFee` on its card) needs that same fee as `fee` in the body: it is charged once, with the take, and nothing is charged or taken when it differs from the price now.",
			errors: errors(
				[409, "ALREADY_ACTIVE", "All of your contract places are taken"],
				[409, "ALREADY_HELD", "You already have this contract"],
				[409, "OFFER_GONE", "No copy of this contract is left on the board"],
				[409, "CONTRACT_DISABLED", "The contract was taken off the board"],
				[409, "LEVEL_REQUIRED", "The contract needs a higher level"],
				[409, "RANK_LOCKED", "The class rank is not unlocked yet"],
				[409, "SIDE_LIMIT", "The side contracts of today are used up"],
				[
					409,
					"GUILD_LIMIT",
					"A guild contract was taken as often as one week allows",
				],
				[409, "NO_TASKS", "The contract has no tasks"],
				[409, "FEE_UNCONFIRMED", "It has an entry fee and none was sent"],
				[409, "FEE_CHANGED", "The entry fee sent is not the fee now"],
				[409, "INSUFFICIENT_FUNDS", "Too few credits or gems for the fee"],
				[404, "PROFILE_NOT_FOUND", "No game profile"]
			),
			response: HubTakeResultSchema,
			summary: "Take a contract from the Contract market",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.take", max: 10, windowMs: 60_000 }),
		once,
		validate("param", idParam),
		validate("json", HubTakeBodySchema),
		async (c) => {
			const user = currentUser(c);
			const result = await takeContract(
				user.id,
				c.req.valid("param").id,
				c.req.valid("json").fee
			);
			return c.json({
				deadline: result.deadline.toISOString(),
				hub: await buildHub(user.id),
				name: result.name,
				runId: result.runId,
			});
		}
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
		once,
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await claimContract(user.id, c.req.valid("param").id);
			return c.json({ ...result, hub: await buildHub(user.id) });
		}
	)
	.post(
		"/contracts/claim-jobs",
		describe({
			description:
				"Claims finished runs one after the other as one saved job (`GET /api/bulk-jobs/:id`). A run that cannot be claimed is skipped with its reason. `key` is made once per press: the same key again, or a press while another claim runs, answers that job with `started: false`.",
			response: bulkJobStartSchema,
			summary: "Claim many finished contracts as one saved job",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.claim", max: 20, windowMs: 60_000 }),
		validate(
			"json",
			z.object({
				ids: z.array(objectId).min(1).max(CLAIM_ALL_MAX),
				key: z.string().trim().min(8).max(100),
			})
		),
		async (c) =>
			c.json(await startContractsJob(currentUser(c).id, c.req.valid("json")))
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
		once,
		validate("param", idParam),
		async (c) => {
			const user = currentUser(c);
			const result = await dropContract(user.id, c.req.valid("param").id);
			return c.json({ ...result, hub: await buildHub(user.id) });
		}
	)
	.put(
		"/contracts/:id/pin",
		describe({
			description:
				"Track (pin) or untrack an open market contract, side contract or class contract the player holds (`:id` is the run id of a running or finished, unclaimed card). Tracked cards come first and show in the tracked list.",
			errors: errors([404, "NOT_FOUND", "Not one of your open contracts"]),
			response: HubResultSchema,
			summary: "Pin or unpin an open contract",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.pin", max: 30, windowMs: 60_000 }),
		once,
		validate("param", idParam),
		validate("json", questPinBodySchema),
		async (c) => {
			const user = currentUser(c);
			await pinHubContract(
				user.id,
				c.req.valid("param").id,
				c.req.valid("json").pinned
			);
			return c.json({ hub: await buildHub(user.id) });
		}
	)
	.put(
		"/quests/:id/pin",
		describe({
			errors: errors([
				404,
				"NOT_FOUND",
				"Not one of your active daily contracts",
			]),
			response: HubResultSchema,
			summary: "Pin or unpin an active daily contract",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.pin", max: 30, windowMs: 60_000 }),
		once,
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
				[404, "NOT_FOUND", "Not one of your active daily contracts"],
				[409, "ALREADY_REPORTED", "You already reported this daily contract"]
			),
			response: HubResultSchema,
			summary: "Report a problem with an active daily contract",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "progression.hub.report", max: 3, windowMs: 60_000 }),
		once,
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
				[404, "SET_UNAVAILABLE", "No live campaign contract with this id"],
				[409, "ALREADY_ACCEPTED", "The campaign contract is already running"],
				[409, "LIMIT_EXCEEDED", "Over the 60 active goals"],
				[
					403,
					"REQUIREMENTS_UNMET",
					"Another campaign contract must be finished first",
				],
				[404, "PROFILE_NOT_FOUND", "No game profile"]
			),
			response: HubPackResultSchema,
			summary: "Start a campaign contract, or resume a dropped one",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		once,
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
				[409, "NOT_ACCEPTED", "The campaign contract is not running"],
				[409, "ALREADY_DISABLED", "The campaign contract is already dropped"],
				[409, "ALREADY_COMPLETED", "The campaign contract is finished"]
			),
			response: HubPackResultSchema,
			summary: "Drop a campaign contract (progress is kept)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "challenges.toggle", max: 30, windowMs: 60_000 }),
		once,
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
