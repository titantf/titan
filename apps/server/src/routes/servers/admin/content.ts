// In-game content: the published plugin build (configure.php). The chat commands
// (./commands), the map library (./maps) and the map requests (./map-requests)
// are mounted here too.

import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	currentUser,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { getGameVersion } from "../../../services/servers/game";
import { setPublishedBuildRequired } from "../../../services/servers/stable-build";
import { announcePatch } from "../version";
import { commandRoutes } from "./commands";
import { mapRequestRoutes } from "./map-requests";
import { mapRoutes } from "./maps";

/** What the staff log says about the New Patch message. */
function announceNote(asked: boolean, posted: boolean): string {
	if (!asked) {
		return "";
	}
	return posted ? " (announced)" : " (Discord did not get the message)";
}

export const contentRoutes = new Hono<AppEnv>()
	.route("/", commandRoutes)
	.route("/", mapRoutes)
	.route("/", mapRequestRoutes)

	/* ------------------------------ versioning ------------------------------ */
	.get("/version", requireRole("root"), async (c) =>
		c.json(await getGameVersion())
	)
	.put(
		"/version",
		requireRole("root"),
		idempotent(),
		// The build itself is the plugins-stable release (published-build-sync,
		// titantf/titan#1044): staff only choose whether servers must take it
		// at once. Version numbers, name or commit in the body are ignored.
		validate(
			"json",
			z.object({
				announce: z.boolean().default(false),
				required: z.boolean(),
			})
		),
		async (c) => {
			const user = currentUser(c);
			const { announce, required } = c.req.valid("json");
			const before = await getGameVersion();
			const version = await setPublishedBuildRequired(required, user.id);
			const announced = announce && (await announcePatch(version));
			await logStaffAction(
				staffActorOf(c),
				`set build ${version.version} to ${required ? "required" : "optional"} (was ${before.required ? "required" : "optional"})${announceNote(announce, announced)}`
			);
			return c.json({ ...version, announced });
		}
	);
