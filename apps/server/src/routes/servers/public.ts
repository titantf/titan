// Public server-browser / maps / commands endpoints (legacy servers.php,
// load_servers.php, load_topservers.php, load_playercount.php,
// load_server_stats.php, disconnects.php, commands.php, maps.php,
// load_mapscenter.php, load_newestmaps.php, randomserver.php).

import { mapNameSchema } from "@hype/contracts/maps";
import { serverCostsSchema, serverStatsSchema } from "@hype/contracts/servers";
import {
	GameServerModel,
	MAP_REQUEST_TYPES,
	MapRequestModel,
	NewMapModel,
	ServerCommandModel,
	ServerStatModel,
} from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import {
	buildSections,
	countryCounts,
	regionAggregates,
} from "../../services/servers/browser-model";
import { getServerCosts } from "../../services/servers/costs";
import { recentDisconnects } from "../../services/servers/disconnects";
import {
	getServersConfig,
	hexColor,
	postWebhook,
} from "../../services/servers/discord";
import {
	toNewMapDto,
	toOwnMapRequestDto,
	toServerCommandDto,
	toServerNewsDto,
} from "../../services/servers/dto";
import {
	connectTarget,
	mapDownloadUrl,
	REGION_SLUGS,
} from "../../services/servers/format";
import { activeNews, getGameVersion } from "../../services/servers/game";
import {
	getPlayerCount,
	getServerViews,
	getTopServers,
} from "../../services/servers/live";
import { getServerStats } from "../../services/servers/stats";
import { cached } from "../../services/stats/cache";

const YEAR_SECONDS = 31_556_926;

const regionQuery = z.object({
	region: z
		.enum(["asia", "hk", "eu", "us", "br", "uk", "au", "ru", "dev", ""])
		.optional(),
});

/** Freshness of the shared server-browser payload (A2S polls every 15 s, plugin events at once). */
export const SERVER_LIST_TTL_MS = 2000;

export const publicRoutes = new Hono<AppEnv>()
	/** GET /api/servers?region=asia|hk|eu|us|br|uk|au|ru|dev — full browser payload. */
	.get("/", validate("query", regionQuery), async (c) => {
		const slug = c.req.valid("query").region ?? "";
		const region =
			slug === "dev" || slug === ""
				? slug
				: REGION_SLUGS[slug as keyof typeof REGION_SLUGS];
		// Viewer-independent and polled every 5 s by every open browser tab:
		// one computation per SERVER_LIST_TTL_MS per process (in-flight dedupe).
		// The serialised body of each region (at most 9) lives on the same
		// entry, so it expires with the views it was built from.
		const list = await cached(
			"servers:views",
			SERVER_LIST_TTL_MS,
			async () => ({
				...(await getServerViews()),
				bodies: new Map<string, string>(),
				computedAt: new Date().toISOString(),
			})
		);
		let body = list.bodies.get(slug);
		if (body === undefined) {
			const { raid, statusKnown, views } = list;
			body = JSON.stringify({
				countries: countryCounts(views),
				dailyRaid: raid,
				region: slug,
				regions: regionAggregates(views),
				/** Changes whenever any listed server changes (sum of the per-server revisions). */
				revision: views.reduce((sum, v) => sum + v.revision, 0),
				sections: buildSections(views, region, raid),
				servers: views,
				/** False: the status check stopped, so "down" means unknown. */
				statusKnown,
				updatedAt: list.computedAt,
			});
			list.bodies.set(slug, body);
		}
		c.header("Cache-Control", "no-store");
		return c.body(body, 200, { "Content-Type": "application/json" });
	})
	/** GET /api/servers/top — navbar "Quick Join" + "Chill Zone". */
	.get("/top", async (c) => {
		cacheFor(c, 5, { staleWhileRevalidate: 10 });
		return c.json(await getTopServers());
	})
	/** GET /api/servers/playercount — web (30 min) + in-game players. */
	.get("/playercount", async (c) => {
		cacheFor(c, 10, { staleWhileRevalidate: 20 });
		return c.json(await getPlayerCount());
	})
	/** GET /api/servers/costs — monthly server-cost progress (donations this month). */
	.get(
		"/costs",
		describe({
			response: serverCostsSchema,
			summary: "Donations this month vs the monthly server-cost goal",
		}),
		async (c) => {
			cacheFor(c, 60, { staleWhileRevalidate: 120 });
			return c.json(await getServerCosts());
		}
	)
	/** GET /api/servers/random — connect targets for the random auto-join tool. */
	.get("/random", async (c) => {
		const servers = await GameServerModel.find({ enabled: true })
			.select("address alias countryId")
			.lean();
		cacheFor(c, 60, { staleWhileRevalidate: 120 });
		return c.json({
			items: servers
				.filter((s) => !s.address.includes("download."))
				.map((s) => ({
					address: connectTarget(s),
					countryId: s.countryId,
				})),
		});
	})
	/** GET /api/servers/disconnects — 50 most recent player disconnects. */
	.get("/disconnects", async (c) => {
		const items = await recentDisconnects();
		cacheFor(c, 15, { staleWhileRevalidate: 30 });
		return c.json({ items });
	})
	/** GET /api/servers/commands — in-game command reference. */
	.get("/commands", async (c) => {
		const rows = await ServerCommandModel.find({})
			.sort({ category: 1, command: 1 })
			.select("category command alias description")
			.lean();
		cacheFor(c, 300, { staleWhileRevalidate: 600 });
		return c.json({ items: rows.map(toServerCommandDto) });
	})
	/**
	 * GET /api/servers/maps?scope=year|newest
	 * year = Maps Center (added within the last year, date DESC, map ASC);
	 * newest = the 4 latest additions; all = everything (admin list).
	 */
	.get(
		"/maps",
		validate(
			"query",
			z.object({
				scope: z.enum(["year", "newest", "all"]).default("year"),
			})
		),
		async (c) => {
			const { scope } = c.req.valid("query");
			const filter =
				scope === "year"
					? { addedAt: { $gte: new Date(Date.now() - YEAR_SECONDS * 1000) } }
					: {};
			const query = NewMapModel.find(filter).sort({ addedAt: -1, map: 1 });
			if (scope === "newest") {
				query.limit(4);
			}
			const [items, config] = await Promise.all([
				query.lean(),
				getServersConfig(),
			]);
			cacheFor(c, 60, { staleWhileRevalidate: 120 });
			return c.json({
				fastDlBaseUrl: config.fastDlBaseUrl,
				items: items.map(toNewMapDto),
			});
		}
	)
	/** GET /api/servers/maps/info/:map — map page: added date, live servers, history. */
	.get(
		"/maps/info/:map",
		validate("param", z.object({ map: mapNameSchema })),
		async (c) => {
			const { map } = c.req.valid("param");
			const [entry, config, { views }, history] = await Promise.all([
				NewMapModel.findOne({ map }).sort({ addedAt: -1 }).lean(),
				getServersConfig(),
				getServerViews(Date.now(), false),
				ServerStatModel.aggregate<{
					_id: string;
					peak: number;
					samples: number;
				}>([
					{
						$match: {
							date: { $gte: new Date(Date.now() - 30 * 86_400_000) },
							map,
						},
					},
					{
						$group: {
							_id: { $dateToString: { date: "$date", format: "%Y-%m-%d" } },
							peak: { $max: { $subtract: ["$players", "$bots"] } },
							samples: { $sum: 1 },
						},
					},
					{ $sort: { _id: 1 } },
				]),
			]);
			const live = views.filter((v) => v.state?.map === map);
			if (!entry && live.length === 0 && history.length === 0) {
				throw notFound("Unknown map");
			}
			return c.json({
				addedAt: entry?.addedAt ?? null,
				downloadUrl: mapDownloadUrl(config.fastDlBaseUrl, map),
				history: history.map((h) => ({
					day: h._id,
					peak: Math.max(0, h.peak),
				})),
				map,
				servers: live,
				thumbnailUrl: entry?.thumbnailUrl ?? "",
			});
		}
	)
	/** POST /api/servers/maps/requests — logged-in map addition/update/removal request. */
	.post(
		"/maps/requests",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "servers.maprequest", max: 3, windowMs: 3_600_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				link: z
					.union([z.url({ protocol: /^https?$/ }).max(500), z.literal("")])
					.default(""),
				mapName: z.string().trim().min(1).max(128),
				reason: z.string().trim().min(1).max(2000),
				type: z.enum(MAP_REQUEST_TYPES),
			})
		),
		async (c) => {
			const user = currentUser(c);
			const profile = currentProfile(c);
			const body = c.req.valid("json");
			const doc = await MapRequestModel.create({
				link: body.link,
				mapName: cleanText(body.mapName, 128),
				reason: cleanText(body.reason, 2000),
				steamId: profile.steamId,
				type: body.type,
				userId: user.id,
			});
			const config = await getServersConfig();
			if (config.mapRequestWebhookUrl) {
				const description = (
					body.link ? `${body.link}\n\n${doc.reason}` : doc.reason
				).slice(0, 250);
				// Fire and forget: a Discord outage must not fail the request
				// (failures are logged as `webhook.failed`).
				postWebhook(
					config.mapRequestWebhookUrl,
					{
						allowed_mentions: { parse: [] },
						embeds: [
							{
								color: hexColor("#ff9d00"),
								description,
								title: `New Map Request: ${doc.mapName} (${doc.type})`,
								url: `${config.siteUrl}/admin/servers/maps`,
							},
						],
					},
					fetch,
					"servers.map_request"
				);
			}
			return c.json({ id: String(doc._id), status: doc.status }, 201);
		}
	)
	/** GET /api/servers/maps/requests/mine — the caller's own requests. */
	.get("/maps/requests/mine", requireUser, async (c) => {
		const user = currentUser(c);
		const items = await MapRequestModel.find({ userId: user.id })
			.sort({ createdAt: -1 })
			.limit(50)
			.select("type mapName link reason status reviewNote createdAt")
			.lean();
		return c.json({ items: items.map(toOwnMapRequestDto) });
	})
	/** GET /api/servers/news — in-game news currently showing. */
	.get("/news", async (c) =>
		c.json({ items: (await activeNews()).map(toServerNewsDto) })
	)
	/** GET /api/servers/version — current plugin build. */
	.get("/version", async (c) => c.json(await getGameVersion()))
	/** GET /api/servers/stats?address=host:port — legacy load_server_stats.php?ip= */
	.get(
		"/stats",
		describe({
			response: serverStatsSchema.extend({ address: z.string() }),
			summary: "Player-count charts of one server",
		}),
		validate("query", z.object({ address: z.string().trim().min(3).max(255) })),
		async (c) => {
			const { address } = c.req.valid("query");
			cacheFor(c, 60, { staleWhileRevalidate: 240 });
			return c.json({ address, ...(await getServerStats(address)) });
		}
	)
	/** GET /api/servers/:id — one server (live state + players) + charts. */
	.get("/:id", validate("param", z.object({ id: objectId })), async (c) => {
		const { id } = c.req.valid("param");
		const { views } = await getServerViews();
		const server = views.find((v) => v.serverId === id);
		if (!server) {
			throw notFound("Server not found");
		}
		return c.json({
			server,
			stats: await getServerStats(server.address),
		});
	});
