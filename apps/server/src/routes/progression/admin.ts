// Work package: progression — admin tooling (no legacy page: quests, campaigns
// and contracts were edited in MySQL directly). Admin role required.

import { staffReasonSchema } from "@hype/contracts/admin";
import {
	CLASS_TIERS,
	type ClassTier,
	RANK_LIMITS,
} from "@hype/contracts/contract-ranks";
import {
	contractMetaSchema,
	contractsSettingsSchema,
} from "@hype/contracts/contracts-hub-staff";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { BattlepassRewardModel, CampaignModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { ContractAcceptSoundSchema } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	badRequest,
	notFound,
	objectId,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { logStaffAction } from "../../services/admin/logs";
import {
	contractsConfig,
	updateContractsConfig,
} from "../../services/game/challenges-contracts/config";
import {
	rankRules,
	updateRankRules,
} from "../../services/game/challenges-contracts/ranks";
import { assertNoGemPrices } from "../../services/inventory/staff-items/gem-reward-guard";
import {
	campaignRewards,
	createCampaign,
	createContract,
	progressionAdminOverview,
	updateCampaign,
	updateContract,
} from "../../services/progression/admin";
import {
	contractMeta,
	updateContractMeta,
} from "../../services/progression/contract-meta";
import {
	contractRewardsInput,
	contractTasksInput,
	contractTemplates,
	replaceContractRewards,
	replaceContractTasks,
} from "../../services/progression/contract-templates";
import {
	broadcastRestock,
	restockContracts,
} from "../../services/progression/contracts";
import { setSeasonEnd } from "../../services/progression/seasons/end";
import { seasonPayouts } from "../../services/progression/seasons/payouts";
import { questAdminRoutes } from "./quests-admin";
import { seasonPlanAdminRoutes } from "./season-plans-admin";

const idParam = z.object({ id: objectId });
const seasonNumberParam = z.object({
	number: z.coerce.number().int().min(1).max(100_000),
});
const seasonEndInput = z.object({
	endsAt: isoDateTimeSchema,
	reason: staffReasonSchema.shape.reason,
});
const seasonSchema = z.object({
	endsAt: z.string(),
	frozenAt: z.string().nullable(),
	name: z.string(),
	number: z.number().int(),
	players: z.number().int(),
	rewardsPaidAt: z.string().nullable(),
	startsAt: z.string(),
	status: z.enum(["active", "frozen"]),
});

const rankNumber = (limits: { max: number; min: number }) =>
	z.number().int().min(limits.min).max(limits.max);
const rankRule = z.object({
	clears: rankNumber(RANK_LIMITS.clears),
	minLevel: rankNumber(RANK_LIMITS.minLevel),
	timeLimitDays: rankNumber(RANK_LIMITS.timeLimitDays),
});
const rankRulesSchema = z.object(
	Object.fromEntries(CLASS_TIERS.map((tier) => [tier, rankRule])) as Record<
		ClassTier,
		typeof rankRule
	>
);
const rankRulesResponse = z.object({ rules: rankRulesSchema });
const rankRulesInput = z.object({
	reason: staffReasonSchema.shape.reason,
	rules: rankRulesSchema,
});

const campaignInput = z.object({
	banner: z
		.string()
		.trim()
		.max(500)
		.refine((v) => v === "" || v.startsWith("/") || v.startsWith("https://"), {
			message: "Banner must be https:// or a site path",
		}),
	enabled: z.boolean(),
	endsAt: isoDateTimeSchema,
	name: z.string().trim().min(1).max(120),
	slug: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-_]{1,64}$/, "Use letters, digits, - or _"),
	startsAt: isoDateTimeSchema,
});

const contractInput = z.object({
	/**
	 * Voice line played in game to the player who accepts it (#328): a path
	 * under sound/, or null for the generic accept sound.
	 */
	acceptSound: ContractAcceptSoundSchema.nullable().optional(),
	chance: z.number().int().min(0).max(100),
	description: z.string().trim().max(1000),
	enabled: z.boolean(),
	expireSeconds: z
		.number()
		.int()
		.min(0)
		.max(60 * 60 * 24 * 365),
	maxQuantity: z.number().int().min(0).max(100),
	name: z.string().trim().max(120),
});

const seasonRewardSchema = z.object({
	chests: z.object({ count: z.number().int(), tier: z.string() }),
	creditsCents: z.number().int(),
	gems: z.number().int(),
	xp: z.number().int(),
});
const seasonPayoutsSchema = z.object({
	items: z.array(
		z.object({
			at: z.string(),
			player: z.object({
				avatar: z.string(),
				name: z.string(),
				steamId: z.string(),
			}),
			rank: z.number().int(),
			reward: seasonRewardSchema.nullable(),
			skip: z.enum(["banned", "deleted", "excluded"]).nullable(),
			status: z.enum(["paid", "skipped"]),
		})
	),
	preview: z.object({ chestsReady: z.boolean() }).nullable(),
	season: z.object({
		name: z.string(),
		number: z.number().int(),
		rewardsPaidAt: z.string().nullable(),
		status: z.enum(["active", "frozen"]),
	}),
	totals: z.object({
		chests: z.number().int(),
		creditsCents: z.number().int(),
		gems: z.number().int(),
		paid: z.number().int(),
		xp: z.number().int(),
	}),
});

export const progressionAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("admin"))
	.get("/overview", async (c) => c.json(await progressionAdminOverview()))
	/* daily contracts: ./quests-admin */
	.route("/quests", questAdminRoutes)
	.route("/season-plans", seasonPlanAdminRoutes)
	/** Who was paid for a season's top 100, and what (#753). */
	.get(
		"/seasons/:number/rewards",
		describe({
			response: seasonPayoutsSchema,
			summary:
				"A season's top 100 rewards: paid and skipped places (while it runs, what would be paid if it froze now)",
		}),
		validate(
			"param",
			z.object({ number: z.coerce.number().int().min(1).max(100_000) })
		),
		async (c) => {
			const body = await seasonPayouts(c.req.valid("param").number);
			if (!body) {
				throw notFound("Season not found");
			}
			return c.json(body);
		}
	)
	/** Move the end of the running season (#872): it freezes and pays then. */
	.patch(
		"/seasons/:number",
		describe({
			response: seasonSchema,
			summary: "Move the end of the running season (audited)",
		}),
		idempotent(),
		validate("param", seasonNumberParam),
		validate("json", seasonEndInput),
		async (c) => {
			const { endsAt, reason } = c.req.valid("json");
			return c.json(
				await setSeasonEnd(
					c.req.valid("param").number,
					new Date(endsAt),
					staffActorOf(c),
					reason
				)
			);
		}
	)
	.post(
		"/campaigns",
		describe({ status: 201 }),
		idempotent(),
		validate("json", campaignInput),
		async (c) => c.json(await createCampaign(c.req.valid("json")), 201)
	)
	.patch(
		"/campaigns/:id",
		idempotent(),
		validate("param", idParam),
		validate("json", campaignInput.partial()),
		async (c) =>
			c.json(await updateCampaign(c.req.valid("param").id, c.req.valid("json")))
	)
	.get("/campaigns/:id/rewards", validate("param", idParam), async (c) =>
		c.json({ items: await campaignRewards(c.req.valid("param").id) })
	)
	/** Replace the whole reward track of a campaign. */
	.put(
		"/campaigns/:id/rewards",
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				rewards: z
					.array(
						z.object({
							itemId: objectId,
							level: z.number().int().min(0).max(1000),
						})
					)
					.max(2000),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { rewards } = c.req.valid("json");
			const campaign = await CampaignModel.findById(id, { name: 1 }).lean<{
				name?: string;
			}>();
			if (!campaign) {
				throw notFound("Campaign not found");
			}
			const itemIds = [...new Set(rewards.map((r) => r.itemId))];
			const found = await StoreItemModel.countDocuments({
				_id: { $in: itemIds },
			});
			if (found !== itemIds.length) {
				throw badRequest("Unknown item in rewards");
			}
			await withTransaction(async (session) => {
				await assertNoGemPrices(itemIds, session);
				const removed = await BattlepassRewardModel.deleteMany(
					{ campaignId: id },
					{ session }
				);
				if (rewards.length) {
					await BattlepassRewardModel.insertMany(
						rewards.map((r) => ({ ...r, campaignId: id })),
						{ session }
					);
				}
				const levels = rewards
					.map((r) => `L${r.level}:${r.itemId}`)
					.slice(0, 50)
					.join(", ");
				await logStaffAction(
					staffActorOf(c),
					`replaced the reward track of campaign "${campaign.name ?? id}" (${id}): ${removed.deletedCount} → ${rewards.length} rewards${levels ? ` [${levels}${rewards.length > 50 ? ", …" : ""}]` : ""}`,
					{ session }
				);
			});
			return c.json({ count: rewards.length });
		}
	)
	.post(
		"/contracts",
		describe({ status: 201 }),
		idempotent(),
		validate("json", contractInput),
		async (c) => c.json(await createContract(c.req.valid("json")), 201)
	)
	.patch(
		"/contracts/:id",
		idempotent(),
		validate("param", idParam),
		validate("json", contractInput.partial()),
		async (c) =>
			c.json(await updateContract(c.req.valid("param").id, c.req.valid("json")))
	)
	/** Task templates + rewards of a contract (legacy job_task / job_reward). */
	.get("/contracts/:id/templates", validate("param", idParam), async (c) =>
		c.json(await contractTemplates(c.req.valid("param").id))
	)
	/** Replace the task templates (a contract without tasks is never offered). */
	.put(
		"/contracts/:id/tasks",
		idempotent(),
		validate("param", idParam),
		validate("json", contractTasksInput),
		async (c) => {
			const { tasks, version } = c.req.valid("json");
			return c.json(
				await replaceContractTasks(
					c.req.valid("param").id,
					tasks,
					staffActorOf(c),
					version
				)
			);
		}
	)
	/** Replace the rewards granted when a run is completed. */
	.put(
		"/contracts/:id/rewards",
		idempotent(),
		validate("param", idParam),
		validate("json", contractRewardsInput),
		async (c) =>
			c.json(
				await replaceContractRewards(
					c.req.valid("param").id,
					c.req.valid("json").rewards,
					staffActorOf(c)
				)
			)
	)
	/** The class contract rank ladder (S Class to 100 Year Quest). */
	.get(
		"/contract-ranks",
		describe({ response: rankRulesResponse, summary: "Contract rank ladder" }),
		async (c) => c.json({ rules: await rankRules() })
	)
	/** Replace the rank ladder (audited with before and after). */
	.put(
		"/contract-ranks",
		describe({
			response: rankRulesResponse,
			summary: "Replace the contract rank ladder",
		}),
		idempotent(),
		validate("json", rankRulesInput),
		async (c) => {
			const { reason, rules } = c.req.valid("json");
			return c.json({
				rules: await updateRankRules(rules, staffActorOf(c), reason),
			});
		}
	)
	/** Manual restock (legacy dailyjobs.php?key=…[&new]). */
	.post(
		"/contracts/restock",
		idempotent(),
		validate(
			"json",
			z.object({
				onlyEmpty: z.boolean().default(false),
				reason: staffReasonSchema.shape.reason,
			})
		),
		async (c) => {
			const { onlyEmpty, reason } = c.req.valid("json");
			const result = await restockContracts({ onlyEmpty });
			const broadcast = await broadcastRestock();
			await logStaffAction(
				staffActorOf(c),
				`restocked contracts${onlyEmpty ? " (empty only)" : ""}: ${JSON.stringify(result)} (${reason})`
			);
			return c.json({ ...result, broadcast });
		}
	)
	/** Staff tunables of contracts (places, side contracts per day). */
	.get(
		"/contracts/config",
		describe({
			response: contractsSettingsSchema,
			summary: "Contract settings",
		}),
		async (c) => c.json(await contractsConfig())
	)
	.put(
		"/contracts/config",
		describe({
			response: contractsSettingsSchema,
			summary: "Change the contract settings (audited)",
		}),
		idempotent(),
		validate(
			"json",
			contractsSettingsSchema.partial().extend(staffReasonSchema.shape)
		),
		async (c) => {
			const { reason, ...settings } = c.req.valid("json");
			return c.json(
				await updateContractsConfig(settings, staffActorOf(c), reason)
			);
		}
	)
	/** How a contract plays in game: giver, stars, time, category, rank, level gate. */
	.get(
		"/contracts/:id/meta",
		describe({
			response: contractMetaSchema,
			summary: "Contract game settings",
		}),
		validate("param", idParam),
		async (c) => c.json(await contractMeta(c.req.valid("param").id))
	)
	.put(
		"/contracts/:id/meta",
		describe({
			response: contractMetaSchema,
			summary: "Change a contract's game settings (audited)",
		}),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				meta: contractMetaSchema,
				reason: staffReasonSchema.shape.reason,
			})
		),
		async (c) => {
			const { meta, reason } = c.req.valid("json");
			return c.json(
				await updateContractMeta(
					c.req.valid("param").id,
					meta,
					staffActorOf(c),
					reason
				)
			);
		}
	);
