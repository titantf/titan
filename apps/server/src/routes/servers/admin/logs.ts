// Staff logs: seed requests (heartbeat_seed) and the connect log.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	GameServerModel,
	HeartbeatSeedModel,
	ProfileModel,
	ServerConnectModel,
} from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../../lib/http";
import { toServerConnectDto } from "../../../services/servers/dto";

export const logsRoutes = new Hono<AppEnv>()
	/* ---------------------------------- logs -------------------------------- */
	/** GET /seeds — recent "looking for players" requests. */
	.get("/seeds", requireRole("mod"), async (c) => {
		const seeds = await HeartbeatSeedModel.find({})
			.sort({ createdAt: -1 })
			.limit(50)
			.lean();
		const [servers, profiles] = await Promise.all([
			GameServerModel.find({ _id: { $in: seeds.map((s) => s.serverId) } })
				.select("address countryId legacyId")
				.lean(),
			ProfileModel.find({ steamId: { $in: seeds.map((s) => s.steamId) } })
				.select("steamId name")
				.lean(),
		]);
		const serverById = new Map(servers.map((s) => [String(s._id), s]));
		const nameBySteam = new Map(profiles.map((p) => [p.steamId, p.name]));
		return c.json({
			items: seeds.map((s) => ({
				broadcasted: s.broadcasted,
				createdAt: s.createdAt,
				id: String(s._id),
				name: plainPlayerName(nameBySteam.get(s.steamId)),
				server: serverById.get(String(s.serverId))?.address ?? null,
				steamId: s.steamId,
			})),
		});
	})
	/** GET /connects — recent player connects (connect log). */
	.get(
		"/connects",
		requireRole("mod"),
		validate("query", cursorQuerySchema),
		async (c) => {
			const { cursor, limit } = c.req.valid("query");
			const docs = await ServerConnectModel.find(cursorFilter(cursor))
				.sort({ _id: -1 })
				.limit(limit + 1)
				.lean();
			const page = cursorPage(docs, limit, (d) => ({
				id: d._id,
				v: String(d._id),
			}));
			return c.json({ ...page, items: page.items.map(toServerConnectDto) });
		}
	);
