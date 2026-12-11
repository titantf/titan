// Work package: chemistry (Chemistry Sets). Mounted at /api/chemistry.
// Handlers validate and authorize; ../services/chemistry decides what moves
// (its ChemistryError is a DomainError rendered by the global onError).
// Every mutation is rate limited and idempotent (a retried request replays
// the first answer instead of moving items twice).
import {
	chemistryAbandonResultSchema,
	chemistryAddResultSchema,
	chemistryAddSchema,
	chemistryAdminPageSchema,
	chemistryAdminQuerySchema,
	chemistryCompleteResultSchema,
	chemistryGrantResultSchema,
	chemistryGrantSchema,
	chemistryOverviewSchema,
	chemistryProgressSchema,
	chemistryPurchaseResultSchema,
	chemistryPurchaseSchema,
	chemistryStartSchema,
	chemistryTargetsQuerySchema,
	chemistryTargetsSchema,
} from "@hype/contracts/chemistry";
import { ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, ProfileDoc } from "../lib/http";
import {
	currentProfile,
	HttpError,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import type { RouteError } from "../lib/route-meta";
import { describe } from "../lib/route-meta";
import {
	abandonSet,
	addCopies,
	CHEMISTRY_ERRORS,
	completeSet,
	getOverview,
	listRuns,
	purchaseSet,
	searchTargets,
	staffGrantSet,
	startSet,
} from "../services/chemistry";
import { countCopies } from "../services/chemistry/copies";
import { postAdminDiscord } from "../services/game/server-admin/notify";
import { toItemDefView } from "../services/inventory";
import { me, ownerOf } from "./inventory/shared";

const idParam = z.object({ id: objectId });
const errors = (...keys: (keyof typeof CHEMISTRY_ERRORS)[]): RouteError[] =>
	keys.map((k) => ({ ...CHEMISTRY_ERRORS[k] }));
const tags = ["chemistry"];

export const chemistryRoutes = new Hono<AppEnv>()
	/** The bench, unopened sets and the shelf of the signed-in player. */
	.get(
		"/",
		describe({
			response: chemistryOverviewSchema,
			summary: "Your Chemistry Sets",
			tags,
		}),
		requireUser,
		async (c) => c.json(await getOverview(me(c)))
	)

	/** Items a set can name, with how many plain copies you own. */
	.get(
		"/targets",
		describe({
			response: chemistryTargetsSchema,
			summary: "Search items a Chemistry Set can name",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.targets", max: 60, windowMs: 60_000 }),
		validate("query", chemistryTargetsQuerySchema),
		async (c) => {
			const owner = me(c);
			const defs = await searchTargets(c.req.valid("query").q);
			const items: { item: ReturnType<typeof toItemDefView>; owned: number }[] =
				[];
			for (const def of defs) {
				// biome-ignore lint/performance/noAwaitInLoops: at most 20 small counts
				const { eligible } = await countCopies(owner, def._id);
				items.push({ item: toItemDefView(def), owned: eligible });
			}
			return c.json({ items });
		}
	)

	/** Open an unopened set from your inventory onto the bench. */
	.post(
		"/sets",
		describe({
			errors: errors("notASet", "tooMany", "alreadyActive"),
			response: chemistryProgressSchema,
			status: 201,
			summary: "Start a Chemistry Set",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.start", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("json", chemistryStartSchema),
		async (c) =>
			c.json(await startSet(me(c), c.req.valid("json").inventoryId), 201)
	)

	/** Pour copies of the target in (destroyed; they cannot come back out). */
	.post(
		"/sets/:id/copies",
		describe({
			errors: errors(
				"notFound",
				"alreadyEnded",
				"overfill",
				"notEnough",
				"copiesChanged"
			),
			response: chemistryAddResultSchema,
			summary: "Add copies to a Chemistry Set",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.add", max: 60, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", chemistryAddSchema),
		async (c) => {
			const { count, includeProtected } = c.req.valid("json");
			return c.json(
				await addCopies(me(c), c.req.valid("param").id, count, includeProtected)
			);
		}
	)

	/** At full: one copy of the target in the set's rarity. */
	.post(
		"/sets/:id/complete",
		describe({
			errors: errors("notFound", "alreadyEnded", "notFull"),
			response: chemistryCompleteResultSchema,
			summary: "Complete a full Chemistry Set",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.complete", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await completeSet(me(c), c.req.valid("param").id))
	)

	/** Stop a set: its progress and the set are lost. */
	.post(
		"/sets/:id/abandon",
		describe({
			errors: errors("notFound", "alreadyEnded"),
			response: chemistryAbandonResultSchema,
			summary: "Abandon a Chemistry Set",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.abandon", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await abandonSet(me(c), c.req.valid("param").id))
	)

	/** Buy the shop set (CHEMISTRY_RULES.shop) for a target, in gems. */
	.post(
		"/purchases",
		describe({
			errors: errors("notTarget"),
			response: chemistryPurchaseResultSchema,
			status: 201,
			summary: "Buy a Chemistry Set for gems",
			tags,
		}),
		requireUser,
		rateLimit({ key: "chemistry.purchase", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", chemistryPurchaseSchema),
		async (c) =>
			c.json(await purchaseSet(me(c), c.req.valid("json").targetItemId), 201)
	)

	/** Staff: every run, newest first (read only). */
	.get(
		"/admin/sets",
		describe({
			response: chemistryAdminPageSchema,
			summary: "List Chemistry Set runs (admin)",
			tags,
		}),
		requireRole("admin"),
		validate("query", chemistryAdminQuerySchema),
		async (c) => c.json(await listRuns(c.req.valid("query")))
	)

	/** Root: grant a player an unopened set, with a reason (audit logged). */
	.post(
		"/admin/grants",
		describe({
			errors: [
				...errors("notTarget"),
				{ code: "INVALID_STEAMID", status: 400 },
				{ code: "USER_NOT_FOUND", status: 404 },
				{ code: "SELF_GRANT_FORBIDDEN", status: 403 },
			],
			response: chemistryGrantResultSchema,
			status: 201,
			summary: "Grant a Chemistry Set to a player (root)",
			tags,
		}),
		requireRole("root"),
		rateLimit({ key: "chemistry.grant", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("json", chemistryGrantSchema),
		async (c) => {
			const staff = currentProfile(c);
			const { rarity, reason, steamId, targetItemId } = c.req.valid("json");
			const target = tryToSteamId64(steamId);
			if (!target) {
				throw new HttpError(400, "INVALID_STEAMID", "Invalid Steam ID.");
			}
			const recipient = await ProfileModel.findOne({
				steamId: target,
			}).lean<ProfileDoc>();
			if (!recipient) {
				throw new HttpError(
					404,
					"USER_NOT_FOUND",
					"This player does not exist."
				);
			}
			if (String(staff.userId) === String(recipient.userId)) {
				throw new HttpError(
					403,
					"SELF_GRANT_FORBIDDEN",
					"You cannot grant Chemistry Sets to yourself; ask another root."
				);
			}
			const result = await staffGrantSet(
				{ name: staff.name, steamId: staff.steamId, userId: staff.userId },
				ownerOf(recipient),
				targetItemId,
				rarity,
				reason
			);
			// Best effort, after commit: the staff audit row is the record.
			postAdminDiscord(
				"Chemistry Set granted",
				`${staff.name} (${staff.steamId}) granted ${recipient.name} (${recipient.steamId}) a ${result.set.name}. Reason: ${reason}`
			).catch(() => false);
			return c.json(
				{
					...result,
					recipient: { name: recipient.name, steamId: recipient.steamId },
				},
				201
			);
		}
	);
