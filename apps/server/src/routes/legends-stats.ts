// The Legends contribution ledger (#870), read side. Mounted by ./legends.ts:
// `legendsStatsRoutes` at /api/legends/stats, `legendsLedgerAdminRoutes` at
// /api/legends/admin/ledger with the root-only legends admin.
//
//   GET /stats/:slot              anyone  a legend's stats: totals (healing prevented too, #1002), breakdowns, timeline, top 10 (cached 30 s)
//   GET /stats/:slot/players      anyone  the full leaderboard, a page, sortable (cached 30 s)
//   GET /stats/:slot/ledger       anyone  the legend's ledger rows, newest first, a cursor page
//   GET /stats/players/:steamId   anyone  a player's stats: all legends, a season or one legend
//   GET /admin/ledger/:slot       root    every ledger row of a legend as CSV (a download)
//
// `season` picks a past hunt's legend (the latest hunt's by default). See
// docs/game/LEGENDS.md, "Contribution ledger (#870)".
import { legendSlotParamSchema } from "@hype/contracts/legends-hunt";
import {
	legendBoardQuerySchema,
	legendBoardSchema,
	legendBossStatsQuerySchema,
	legendBossStatsSchema,
	legendLedgerExportQuerySchema,
	legendLedgerPageSchema,
	legendLedgerQuerySchema,
	legendPlayerStatsQuerySchema,
	legendPlayerStatsSchema,
	legendStatsPlayerParamSchema,
} from "@hype/contracts/legends-stats";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, cacheFor, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { legendsNotFound } from "../services/legends/roster";
import { legendFor } from "../services/legends/stats-core";
import { legendPlayerStats } from "../services/legends/stats-player";
import {
	legendBoard,
	legendBossStats,
	legendLedger,
	legendLedgerCsv,
} from "../services/legends/stats-read";

const TAGS = ["legends"];
const NOT_FOUND = [{ code: "LEGENDS_NOT_FOUND", status: 404 }];

const statsLimit = rateLimit({
	key: "legends.stats",
	max: 120,
	windowMs: 60_000,
});
const ledgerLimit = rateLimit({
	key: "legends.stats.ledger",
	max: 60,
	windowMs: 60_000,
});
const playerLimit = rateLimit({
	key: "legends.stats.player",
	max: 60,
	windowMs: 60_000,
});
const exportLimit = rateLimit({
	key: "legends.ledger.export",
	max: 10,
	windowMs: 10 * 60_000,
});

export const legendsStatsRoutes = new Hono<AppEnv>()
	.get(
		"/players/:steamId",
		describe({
			errors: NOT_FOUND,
			response: legendPlayerStatsSchema,
			summary:
				"A player's legend stats: damage, rank and percentile, best minute, classes, weapons, servers, timeline and loot",
			tags: TAGS,
		}),
		playerLimit,
		validate("param", legendStatsPlayerParamSchema),
		validate("query", legendPlayerStatsQuerySchema),
		async (c) => {
			const stats = await legendPlayerStats(
				c.req.valid("param").steamId,
				c.req.valid("query"),
				c.get("user")
			);
			if (!stats) {
				throw legendsNotFound();
			}
			// What a private profile shows depends on who asks.
			cacheFor(c, 30, { scope: "private", staleWhileRevalidate: 0 });
			return c.json(stats);
		}
	)
	.get(
		"/:slot",
		describe({
			errors: NOT_FOUND,
			response: legendBossStatsSchema,
			summary:
				"A legend's stats: totals, damage by class, weapon, server, team, mode and map, over time, the final blow and the top 10",
			tags: TAGS,
		}),
		statsLimit,
		validate("param", legendSlotParamSchema),
		validate("query", legendBossStatsQuerySchema),
		async (c) => {
			const stats = await legendBossStats(
				c.req.valid("param").slot,
				c.req.valid("query")
			);
			if (!stats) {
				throw legendsNotFound();
			}
			cacheFor(c, 30, { staleWhileRevalidate: 30 });
			return c.json(stats);
		}
	)
	.get(
		"/:slot/players",
		describe({
			errors: NOT_FOUND,
			response: legendBoardSchema,
			summary:
				"A legend's full leaderboard, a page, by damage or kills, assists, übers, robot kills, events or last hit",
			tags: TAGS,
		}),
		statsLimit,
		validate("param", legendSlotParamSchema),
		validate("query", legendBoardQuerySchema),
		async (c) => {
			const board = await legendBoard(
				c.req.valid("param").slot,
				c.req.valid("query")
			);
			if (!board) {
				throw legendsNotFound();
			}
			cacheFor(c, 30, { staleWhileRevalidate: 30 });
			return c.json(board);
		}
	)
	.get(
		"/:slot/ledger",
		describe({
			errors: [...NOT_FOUND, { code: "INVALID_CURSOR", status: 400 }],
			response: legendLedgerPageSchema,
			summary:
				"A legend's ledger: per-minute contribution rows, newest first, by player and kind",
			tags: TAGS,
		}),
		ledgerLimit,
		validate("param", legendSlotParamSchema),
		validate("query", legendLedgerQuerySchema),
		async (c) => {
			const page = await legendLedger(
				c.req.valid("param").slot,
				c.req.valid("query"),
				c.get("user")
			);
			if (!page) {
				throw legendsNotFound();
			}
			cacheFor(c, 15, { scope: "private", staleWhileRevalidate: 0 });
			return c.json(page);
		}
	);

/** Root only: mounted inside the legends admin (requireRole("root")). */
export const legendsLedgerAdminRoutes = new Hono<AppEnv>().get(
	"/:slot",
	describe({
		contentType: "text/csv",
		description:
			"Sent as a file download (Content-Disposition: attachment, never cached), oldest row first. Columns: LEGEND_LEDGER_CSV_COLUMNS.",
		errors: NOT_FOUND,
		response: z.string(),
		summary: "Export a legend's contribution ledger as CSV",
		tags: TAGS,
	}),
	exportLimit,
	validate("param", legendSlotParamSchema),
	validate("query", legendLedgerExportQuerySchema),
	async (c) => {
		const boss = await legendFor(
			c.req.valid("param").slot,
			c.req.valid("query").season
		);
		if (!boss) {
			throw legendsNotFound();
		}
		return c.body(legendLedgerCsv(boss._id), 200, {
			"Cache-Control": "no-store",
			"Content-Disposition": `attachment; filename="legend-${boss.season}-${boss.slot}-ledger.csv"`,
			"Content-Type": "text/csv; charset=utf-8",
			"X-Content-Type-Options": "nosniff",
		});
	}
);
