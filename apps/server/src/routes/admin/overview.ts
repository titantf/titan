// Staff console home (#1333). Mounted at /api/admin by ../admin.ts.
//
//   GET /overview/series?range=7d|30d|90d&timezone=   mod   the home's charts
//       (days in that zone, else UTC), KPIs, servers and Team levels this week
//       (../../services/admin/overview-series.ts)
//
// GET /overview (the viewer's follow up counts) stays in ../admin.ts.
import {
	ADMIN_OVERVIEW_RANGES,
	DEFAULT_ADMIN_OVERVIEW_RANGE,
	OVERVIEW_SERVER_HEALTH,
} from "@hype/contracts/admin-overview";
import { ADMIN_RANKS } from "@hype/contracts/admin-xp";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { adminOverviewSeries } from "../../services/admin/overview-series";
import { timezoneQuery } from "../../services/core/zone-days";

const count = z.number().int();
const kpi = z.object({ previous: count.nullable(), value: count });

const seriesSchema = z.object({
	actionsDaily: z.array(
		z.object({
			appeal: count,
			ban: count,
			day: z.string(),
			kick: count,
			mute: count,
			ticket: count,
		})
	),
	generatedAt: z.string(),
	hoursPlayed: kpi,
	needs: z.object({ banAppeals: count, reports: count }),
	newPlayers: kpi,
	onlineNow: kpi,
	playersDaily: z.array(
		z.object({
			day: z.string(),
			hours: count,
			newPlayers: count,
			peakPlayers: count,
		})
	),
	range: z.enum(ADMIN_OVERVIEW_RANGES),
	servers: z.array(
		z.object({
			flag: z.string(),
			health: z.enum(OVERVIEW_SERVER_HEALTH),
			id: z.string(),
			map: z.string(),
			maxPlayers: count,
			name: z.string(),
			players: count,
		})
	),
	staffActions: kpi,
	teamWeek: z.array(
		z.object({
			avatar: z.string().nullable(),
			level: count,
			name: z.string(),
			rank: z.enum(ADMIN_RANKS),
			steamId: z.string().nullable(),
			userId: z.string(),
			xpGained: count,
		})
	),
});

const range = z
	.enum(ADMIN_OVERVIEW_RANGES)
	.default(DEFAULT_ADMIN_OVERVIEW_RANGE);

const readLimit = rateLimit({
	key: "admin.overview-series",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

export const overviewRoutes = new Hono<AppEnv>().get(
	"/overview/series",
	describe({
		response: seriesSchema,
		summary: "Staff home: players, playtime and staff actions over a range",
	}),
	requireRole("mod"),
	readLimit,
	validate("query", z.object({ range, timezone: timezoneQuery })),
	async (c) => {
		const { range: picked, timezone } = c.req.valid("query");
		return c.json(await adminOverviewSeries(picked, { timezone }));
	}
);
