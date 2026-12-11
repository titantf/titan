// Favourite servers (+ seeding push alerts, see services/push/alerts.ts).
//   GET /api/servers/favorites           → FavoriteServerList
//   PUT /api/servers/:id/favorite        { favorited, seedingAlerts? } → SetFavoriteServerResponse
// Contracts: @hype/contracts/push.
import type { FavoriteServerDto } from "@hype/contracts/push";
import {
	MAX_FAVORITE_SERVERS,
	setFavoriteServerSchema,
} from "@hype/contracts/push";
import { FavoriteServerModel, GameServerModel, mongoose } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	HttpError,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cleanHostname } from "../../services/servers/format";
import { isLive } from "../../services/servers/live-state/state";
import { loadLive } from "../../services/servers/live-state/store";

const favoriteResponse = z.object({
	favorited: z.boolean(),
	seedingAlerts: z.boolean(),
	serverId: z.string(),
});

const favoriteDto = z.object({
	address: z.string(),
	createdAt: z.string(),
	live: z
		.object({
			bots: z.number(),
			map: z.string(),
			players: z.number(),
			slots: z.number(),
		})
		.nullable(),
	name: z.string(),
	seedingAlerts: z.boolean(),
	serverId: z.string(),
});

export const favoritesRoutes = new Hono<AppEnv>()
	/**
	 * GET /api/servers/favorites → CursorPage<FavoriteServerDto> (newest
	 * first; bounded by MAX_FAVORITE_SERVERS, so `nextCursor` is always null).
	 * Disabled (hidden) servers are left out.
	 */
	.get(
		"/favorites",
		describe({
			response: z.object({
				items: z.array(favoriteDto),
				nextCursor: z.null(),
			}),
			summary: "My favourite servers",
		}),
		requireUser,
		async (c) => {
			const user = currentUser(c);
			const favorites = await FavoriteServerModel.find({ userId: user.id })
				.sort({ createdAt: -1, _id: -1 })
				.limit(MAX_FAVORITE_SERVERS)
				.lean();
			const servers = await GameServerModel.find({
				_id: { $in: favorites.map((f) => f.serverId) },
				enabled: true,
			})
				.select({ address: 1, alias: 1 })
				.lean();
			const docs = await loadLive(servers.map((s) => s._id));
			const now = new Date();
			const serverById = new Map(servers.map((s) => [String(s._id), s]));
			const items: FavoriteServerDto[] = favorites.flatMap((f) => {
				const server = serverById.get(String(f.serverId));
				if (!server) {
					return [];
				}
				const ping = docs.get(String(server._id));
				return [
					{
						address: server.address,
						createdAt: f.createdAt.toISOString(),
						live:
							ping && isLive(ping, now)
								? {
										bots: ping.bots,
										map: ping.map,
										players: ping.players,
										slots: ping.slots,
									}
								: null,
						name:
							(ping ? cleanHostname(ping.hostname) : "") ||
							server.alias ||
							server.address,
						seedingAlerts: f.seedingAlerts,
						serverId: String(server._id),
					},
				];
			});
			return c.json({ items, nextCursor: null });
		}
	)
	/**
	 * PUT /api/servers/:id/favorite { favorited, seedingAlerts? } — explicit
	 * target state, so a retry never flips it back. `seedingAlerts` defaults to
	 * true for a new favourite and is kept otherwise.
	 */
	.put(
		"/:id/favorite",
		describe({ response: favoriteResponse, summary: "Favourite a server" }),
		requireUser,
		rateLimit({ key: "servers.favorite", max: 120, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("param", z.object({ id: objectId })),
		validate("json", setFavoriteServerSchema),
		async (c) => {
			const user = currentUser(c);
			const { id } = c.req.valid("param");
			const { favorited, seedingAlerts } = c.req.valid("json");
			const userId = new mongoose.Types.ObjectId(user.id);
			const serverId = new mongoose.Types.ObjectId(id);
			if (!favorited) {
				await FavoriteServerModel.deleteOne({ serverId, userId });
				return c.json({ favorited: false, seedingAlerts: false, serverId: id });
			}
			// Hidden (disabled) servers cannot be favourited: GET would leak them.
			const exists = await GameServerModel.exists({
				_id: serverId,
				enabled: true,
			});
			if (!exists) {
				throw notFound("Server not found");
			}
			const current = await FavoriteServerModel.findOne({ serverId, userId })
				.select({ _id: 1 })
				.lean();
			if (
				!current &&
				(await FavoriteServerModel.countDocuments({ userId })) >=
					MAX_FAVORITE_SERVERS
			) {
				throw new HttpError(
					409,
					"FAVORITES_LIMIT",
					`You can favourite up to ${MAX_FAVORITE_SERVERS} servers`
				);
			}
			const now = new Date();
			const update =
				seedingAlerts === undefined
					? { $setOnInsert: { createdAt: now, seedingAlerts: true } }
					: { $set: { seedingAlerts }, $setOnInsert: { createdAt: now } };
			const upsert = () =>
				FavoriteServerModel.findOneAndUpdate({ serverId, userId }, update, {
					returnDocument: "after",
					upsert: true,
				}).lean();
			// A concurrent first favourite loses the unique-index race: retry as an update.
			const row = await upsert().catch((error: unknown) => {
				if ((error as { code?: number }).code === 11_000) {
					return upsert();
				}
				throw error;
			});
			// The count above and the insert are separate steps: concurrent
			// first favourites can both pass it. Re-check and undo ours.
			if (
				!current &&
				row &&
				(await FavoriteServerModel.countDocuments({ userId })) >
					MAX_FAVORITE_SERVERS
			) {
				await FavoriteServerModel.deleteOne({ _id: row._id, userId });
				throw new HttpError(
					409,
					"FAVORITES_LIMIT",
					`You can favourite up to ${MAX_FAVORITE_SERVERS} servers`
				);
			}
			return c.json({
				favorited: true,
				seedingAlerts: row?.seedingAlerts ?? true,
				serverId: id,
			});
		}
	);
