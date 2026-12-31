// Guild contracts: each week a guild's officers pick up to three staff
// contracts and may pin one to the HQ; members' runs fill the bars. Members
// also read this week's rival and the trophy shelf here. Mounted
// under /api/guilds by ../guilds.ts (see the route list there). Rank checks
// happen in services/guilds/contracts.ts inside each transaction.

import {
	guildContractLastWeekSchema,
	guildContractPoolSchema,
	guildContractWeekSchema,
	pickGuildContractSchema,
	pinGuildContractSchema,
} from "@hype/contracts/guild-contracts";
import { guildRivalTrophiesSchema } from "@hype/contracts/guild-rivals";
import { guildTagSchema } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS as RANK } from "@hype/contracts/guilds-limits";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { guildContractLastWeek } from "../../services/guilds/contract-weeks";
import {
	guildContractPool,
	guildContractWeek,
	pickGuildContract,
	pinGuildContract,
} from "../../services/guilds/contracts";
import { guildRivalTrophies } from "../../services/guilds/rivals";
import { actorOf, mutationLimit, tagParam } from "./shared";

const pickParam = z.object({ contractId: objectId, tag: guildTagSchema });

export const guildContractRoutes = new Hono<AppEnv>()
	.get(
		"/:tag/contracts",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
			],
			response: guildContractWeekSchema,
			summary: "This week's guild contracts (member)",
			tags: ["guilds"],
		}),
		requireUser,
		validate("param", tagParam),
		async (c) =>
			c.json(await guildContractWeek(c.req.valid("param").tag, currentUser(c)))
	)
	.get(
		"/:tag/contracts/pool",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
				{ code: "GUILD_RANK_TOO_LOW", status: 403 },
			],
			response: guildContractPoolSchema,
			summary: `Contracts a guild can pick (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		validate("param", tagParam),
		async (c) =>
			c.json(
				await guildContractPool(c.req.valid("param").tag, currentUser(c).id)
			)
	)
	.get(
		"/:tag/contracts/last-week",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
			],
			response: guildContractLastWeekSchema,
			summary: "Last week's guild contract results (member)",
			tags: ["guilds"],
		}),
		requireUser,
		validate("param", tagParam),
		async (c) =>
			c.json(
				await guildContractLastWeek(c.req.valid("param").tag, currentUser(c))
			)
	)
	.get(
		"/:tag/rival-trophies",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
			],
			response: guildRivalTrophiesSchema,
			summary: "This week's guild rival and the trophy shelf (member)",
			tags: ["guilds"],
		}),
		requireUser,
		validate("param", tagParam),
		async (c) =>
			c.json(await guildRivalTrophies(c.req.valid("param").tag, currentUser(c)))
	)
	.post(
		"/:tag/contracts",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
				{ code: "GUILD_RANK_TOO_LOW", status: 403 },
				{ code: "GUILD_CONTRACT_NOT_IN_POOL", status: 404 },
				{ code: "GUILD_CONTRACT_ALREADY_PICKED", status: 409 },
				{ code: "GUILD_CONTRACT_PICKS_FULL", status: 409 },
			],
			response: guildContractWeekSchema,
			summary: `Pick a guild contract for this week (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("contracts"),
		idempotent(),
		validate("param", tagParam),
		validate("json", pickGuildContractSchema),
		async (c) =>
			c.json(
				await pickGuildContract(
					actorOf(c),
					c.req.valid("param").tag,
					c.req.valid("json").contractId
				)
			)
	)
	.put(
		"/:tag/contracts/:contractId/pin",
		describe({
			errors: [
				{ code: "GUILD_NOT_FOUND", status: 404 },
				{ code: "NOT_A_MEMBER", status: 403 },
				{ code: "GUILD_RANK_TOO_LOW", status: 403 },
				{ code: "GUILD_CONTRACT_NOT_PICKED", status: 404 },
			],
			response: guildContractWeekSchema,
			summary: `Pin or unpin a picked guild contract (${RANK.officer}, ${RANK.owner})`,
			tags: ["guilds"],
		}),
		requireUser,
		mutationLimit("contracts"),
		idempotent(),
		validate("param", pickParam),
		validate("json", pinGuildContractSchema),
		async (c) => {
			const { contractId, tag } = c.req.valid("param");
			return c.json(
				await pinGuildContract(
					actorOf(c),
					tag,
					contractId,
					c.req.valid("json").pinned
				)
			);
		}
	);
