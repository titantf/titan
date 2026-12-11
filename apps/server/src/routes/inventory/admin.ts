// Titanium distributor (titanium.php / external/admin/titanium.php). Admin
// and up, like the other item grants (legacy allowed moderators; a grant to
// oneself or an alt could be sold on the market). Grants to oneself are
// refused (another admin has to grant them), and every grant is posted to the
// staff Discord channel.
import { ProfileModel, StoreItemModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, ProfileDoc } from "../../lib/http";
import {
	currentProfile,
	HttpError,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { postAdminDiscord } from "../../services/game/server-admin/notify";
import {
	escapeRegex,
	grantTitanium,
	sortSpec,
	toItemDefView,
} from "../../services/inventory";
import { ownerOf } from "./shared";

export const inventoryAdminRoutes = new Hono<AppEnv>()
	/** titanium.php item picker (non-Titanium items, min 3 chars). */
	.get(
		"/admin/catalog",
		requireRole("admin"),
		validate("query", z.object({ q: z.string().trim().min(3).max(64) })),
		async (c) => {
			const { q } = c.req.valid("query");
			const items = await StoreItemModel.find({
				name: { $options: "i", $regex: escapeRegex(q) },
				quality: { $ne: "Titanium" },
				// The picker does not offer items staff retired.
				retiredAt: null,
			})
				.sort(sortSpec(["type", 1], ["name", 1]))
				.limit(50)
				.lean();
			return c.json({ items: items.map(toItemDefView) });
		}
	)

	/** titanium.php — grant a Titanium variant to a player (staff only). */
	.post(
		"/admin/titanium",
		describe({ summary: "Grant a Titanium item to a player (admin)" }),
		requireRole("admin"),
		rateLimit({ key: "inventory.titanium", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({ itemId: objectId, steamId: z.string().trim().min(1).max(64) })
		),
		async (c) => {
			const staff = currentProfile(c);
			const { itemId, steamId } = c.req.valid("json");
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
					"You cannot grant Titanium items to yourself; ask another admin."
				);
			}
			const result = await grantTitanium(
				{ name: staff.name, steamId: staff.steamId, userId: staff.userId },
				ownerOf(recipient),
				itemId
			);
			// Best effort, after commit: the staff audit row is the record.
			postAdminDiscord(
				"Titanium item granted",
				`${staff.name} (${staff.steamId}) granted ${recipient.name} (${recipient.steamId}) a Titanium ${result.item.name}`
			).catch(() => false);
			return c.json({
				...result,
				recipient: { name: recipient.name, steamId: recipient.steamId },
			});
		}
	);
