// In-game content: the plugin version (configure.php). The chat commands
// (./commands), the map library (./maps), the map requests (./map-requests)
// and the in-game news (./news) are mounted here too.

import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../lib/http";
import { currentUser, requireRole, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { getGameVersion, setGameVersion } from "../../../services/servers/game";
import { announcePatch, versionSchema } from "../version";
import { commandRoutes } from "./commands";
import { mapRequestRoutes } from "./map-requests";
import { mapRoutes } from "./maps";
import { newsRoutes } from "./news";

export const contentRoutes = new Hono<AppEnv>()
	.route("/", commandRoutes)
	.route("/", mapRoutes)
	.route("/", mapRequestRoutes)
	/* in-game news: ./news */
	.route("/", newsRoutes)

	/* ------------------------------ versioning ------------------------------ */
	.get("/version", requireRole("root"), async (c) =>
		c.json(await getGameVersion())
	)
	.put(
		"/version",
		requireRole("root"),
		idempotent(),
		validate(
			"json",
			versionSchema.extend({ announce: z.boolean().default(false) })
		),
		async (c) => {
			const user = currentUser(c);
			const { announce, ...input } = c.req.valid("json");
			const before = await getGameVersion();
			const version = await setGameVersion(input, user.id);
			await logStaffAction(
				staffActorOf(c),
				`set the game version ${JSON.stringify(before)} → ${JSON.stringify(input)}${announce ? " (announced)" : ""}`
			);
			if (announce) {
				await announcePatch(version);
			}
			return c.json(version);
		}
	);
