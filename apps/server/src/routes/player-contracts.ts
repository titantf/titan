// Work package: player-contracts (paid jobs players design in the Workshop).
// Mounted at /api/player-contracts by ./index.ts.
//
//   GET  /                  public   board of live jobs (filters, sort, pages)
//   GET  /options           public   designer options (+ balance and gates when signed in)
//   GET  /mine              user     my jobs, their money and my stats
//   GET  /:id               public   one job (money and review only for author and staff)
//   POST /                  user     design, fund and publish a job
//   POST /:id/cancel        user     author cancels (nobody holding a run)
//   /admin/*                mod      staff queue, approve, reject, take down
import { hasRole } from "@hype/auth";
import {
	playerContractActionResultSchema,
	playerContractBoardQuerySchema,
	playerContractBoardSchema,
	playerContractCreateResultSchema,
	playerContractCreateSchema,
	playerContractDetailSchema,
	playerContractIdParamSchema,
	playerContractMineSchema,
	playerContractOptionsSchema,
} from "@hype/contracts/player-contracts";
import { Hono } from "hono";
import type { AppEnv } from "../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { createPlayerContract } from "../services/player-contracts/create";
import { PLAYER_CONTRACT_ERRORS as E } from "../services/player-contracts/errors";
import {
	myPlayerContracts,
	playerContractBoard,
	playerContractDetail,
	playerContractOptions,
} from "../services/player-contracts/read";
import { cancelContract } from "../services/player-contracts/review";
import { playerContractAdminRoutes } from "./player-contracts/admin";

const TAGS = ["player-contracts"];

const createLimit = rateLimit({
	key: "player-contracts.create",
	max: 10,
	windowMs: 60 * 60 * 1000,
});
const cancelLimit = rateLimit({
	key: "player-contracts.cancel",
	max: 20,
	windowMs: 60 * 60 * 1000,
});

export const playerContractsRoutes = new Hono<AppEnv>()
	.route("/admin", playerContractAdminRoutes)
	.get(
		"/",
		describe({
			response: playerContractBoardSchema,
			summary: "Player Jobs board: live jobs with filters and sort",
			tags: TAGS,
		}),
		validate("query", playerContractBoardQuerySchema),
		async (c) => c.json(await playerContractBoard(c.req.valid("query")))
	)
	.get(
		"/options",
		describe({
			response: playerContractOptionsSchema,
			summary: "Contract Designer options: law modules, maps, gamemodes, gates",
			tags: TAGS,
		}),
		async (c) => c.json(await playerContractOptions(c.get("user")?.id ?? null))
	)
	.get(
		"/mine",
		describe({
			response: playerContractMineSchema,
			summary: "Jobs I posted, their money and my stats",
			tags: TAGS,
		}),
		requireUser,
		async (c) => c.json(await myPlayerContracts(currentUser(c).id))
	)
	.get(
		"/:id",
		describe({
			errors: [E.notFound],
			response: playerContractDetailSchema,
			summary: "One player job",
			tags: TAGS,
		}),
		validate("param", playerContractIdParamSchema),
		async (c) => {
			const user = c.get("user");
			const viewer = user
				? { staff: hasRole(user.role, "mod"), userId: user.id }
				: null;
			return c.json(
				await playerContractDetail(c.req.valid("param").id, viewer)
			);
		}
	)
	.post(
		"/",
		describe({
			errors: [
				E.invalid,
				E.notEligible,
				E.openLimit,
				E.dailyLimit,
				E.insufficientFunds,
			],
			response: playerContractCreateResultSchema,
			status: 201,
			summary: "Design, fund and publish a player job",
			tags: TAGS,
		}),
		requireUser,
		createLimit,
		idempotent(),
		validate("json", playerContractCreateSchema),
		async (c) =>
			c.json(
				await createPlayerContract(currentUser(c).id, c.req.valid("json")),
				201
			)
	)
	.post(
		"/:id/cancel",
		describe({
			errors: [E.notFound, E.notAuthor, E.wrongState, E.runsActive],
			response: playerContractActionResultSchema,
			summary: "Cancel my job (refunds the unpaid escrow, the fee is kept)",
			tags: TAGS,
		}),
		requireUser,
		cancelLimit,
		idempotent(),
		validate("param", playerContractIdParamSchema),
		async (c) =>
			c.json(await cancelContract(c.req.valid("param").id, currentUser(c).id))
	);
