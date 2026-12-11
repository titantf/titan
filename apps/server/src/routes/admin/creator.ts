// Creator tag on the admin player page (/admin/users/:id): read, set and
// clear the YouTube and Twitch handles behind the "YouTuber" / "Twitch
// Streamer" chat prefix. Reads are mod+ like the page; edits are admin+ on
// players below the editor's role (`assertCanModerate`), and every change is
// written to the staff log by the creator service.
import type { AdminCreatorTag } from "@hype/contracts/creator";
import {
	adminCreatorTagSchema,
	creatorPlatformParamSchema,
	creatorTagPatchSchema,
} from "@hype/contracts/creator";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { HttpError, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	clearCreator,
	getCreator,
	setCreator,
} from "../../services/game/players-chat/creator";
import type { TargetUser } from "./shared";
import { actorOf, assertCanModerate, idParam, loadTarget } from "./shared";

const EMPTY_TAG: AdminCreatorTag["tag"] = {
	setAt: null,
	setBy: null,
	source: null,
	twitch: "",
	youtube: "",
};

function steamIdOf(target: TargetUser): string {
	if (!target.steamId) {
		throw new HttpError(
			409,
			"NO_STEAM_ID",
			"This user has no Steam account linked, so no creator tag can be set."
		);
	}
	return target.steamId;
}

export const creatorRoutes = new Hono<AppEnv>()
	/** GET /api/admin/users/:id/creator (mod+). */
	.get(
		"/users/:id/creator",
		describe({
			response: adminCreatorTagSchema,
			summary: "Creator tag of a user",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => {
			const target = await loadTarget(c.req.valid("param").id);
			const body: AdminCreatorTag = target.steamId
				? { steamId: target.steamId, tag: await getCreator(target.steamId) }
				: { steamId: null, tag: EMPTY_TAG };
			return c.json(body);
		}
	)
	/** PATCH /api/admin/users/:id/creator { twitch?, youtube? } (admin+). */
	.patch(
		"/users/:id/creator",
		describe({
			response: adminCreatorTagSchema,
			summary: "Set a user's creator tag handles (admin)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", creatorTagPatchSchema),
		async (c) => {
			const target = await loadTarget(c.req.valid("param").id);
			assertCanModerate(c, target);
			const steamId = steamIdOf(target);
			const tag = await setCreator(
				steamId,
				c.req.valid("json"),
				actorOf(c),
				"admin"
			);
			return c.json({ steamId, tag } satisfies AdminCreatorTag);
		}
	)
	/** DELETE /api/admin/users/:id/creator/:platform (admin+). */
	.delete(
		"/users/:id/creator/:platform",
		describe({
			response: adminCreatorTagSchema,
			summary: "Clear one creator tag handle (admin)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam.extend(creatorPlatformParamSchema.shape)),
		async (c) => {
			const { id, platform } = c.req.valid("param");
			const target = await loadTarget(id);
			assertCanModerate(c, target);
			const steamId = steamIdOf(target);
			const tag = await clearCreator(steamId, platform, actorOf(c));
			return c.json({ steamId, tag } satisfies AdminCreatorTag);
		}
	);
