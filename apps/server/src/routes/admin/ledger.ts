// Any player's ledger for staff (admin+). Mounted at /api/admin by ../admin.ts.
//
//   GET /ledger/:id?currency&kind&from&to&cursor&limit   XP and wallet history
//   GET /ledger/:id/chart?currency&from&to&timezone      balance, in and out per day
//   GET /ledger/:id/items?kind&from&to&cursor&limit      item history entries
//   GET /ledger/:id/check                                balances against the ledger
//   GET /ledger-check                                    latest check of every player
//   POST /ledger-check/run                               check every player now
//
// The same reads as the player's own /api/commerce/ledger, with links to the
// staff pages (services/commerce/ledger-links.ts). The item entries carry
// real names and the reference ids, as the item pages show them to staff.
import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import type {
	LedgerChart,
	LedgerCheck,
	LedgerCheckRun,
	LedgerItem,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import { Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { listItemLedger } from "../../services/commerce/item-ledger";
import { listLedger } from "../../services/commerce/ledger";
import { ledgerChart } from "../../services/commerce/ledger-chart";
import {
	checkPlayerLedger,
	latestLedgerCheck,
	runLedgerCheck,
} from "../../services/commerce/ledger-check";
import {
	itemLedgerQuerySchema,
	itemLedgerResponse,
	ledgerChartQuerySchema,
	ledgerChartResponse,
	ledgerCheckResponse,
	ledgerCheckRunResponse,
	ledgerQuerySchema,
	ledgerResponse,
} from "../commerce/ledger-schemas";
import { idParam } from "./shared";

/** Pages, the chart and the CSV download (pages of 100) share this limit. */
const readLimit = rateLimit({
	key: "admin.ledger",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

/** A full check reads every ledger row: a few per minute is plenty. */
const runLimit = rateLimit({
	key: "admin.ledger-check",
	max: 3,
	store: "memory",
	windowMs: 60_000,
});

export const ledgerAdminRoutes = new Hono<AppEnv>()
	.get(
		"/ledger/:id",
		describe({
			errors: [{ code: "INVALID_RANGE", status: 400 }],
			response: ledgerResponse,
			summary: "A player's XP and wallet history, newest first",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", idParam),
		validate("query", ledgerQuerySchema),
		async (c) => {
			const body: CursorPage<LedgerItem> = await listLedger(
				c.req.valid("param").id,
				c.req.valid("query"),
				"staff"
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger/:id/chart",
		describe({
			errors: [
				{ code: "INVALID_RANGE", status: 400 },
				{ code: "PROFILE_NOT_FOUND", status: 404 },
			],
			response: ledgerChartResponse,
			summary: "A player's balance, in and out per day for one currency",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", idParam),
		validate("query", ledgerChartQuerySchema),
		async (c) => {
			const body: LedgerChart = await ledgerChart(
				c.req.valid("param").id,
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger/:id/items",
		describe({
			errors: [{ code: "INVALID_RANGE", status: 400 }],
			response: itemLedgerResponse,
			summary: "A player's item history entries, newest first",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", idParam),
		validate("query", itemLedgerQuerySchema),
		async (c) => {
			const staff = currentUser(c);
			const body: CursorPage<ItemLedgerRow> = await listItemLedger(
				c.req.valid("param").id,
				c.req.valid("query"),
				{ id: staff.id, role: staff.role }
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger/:id/check",
		describe({
			response: ledgerCheckResponse,
			summary: "Whether each of a player's balances equals their ledger",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", idParam),
		async (c) => {
			const body: LedgerCheck = await checkPlayerLedger(
				c.req.valid("param").id
			);
			return c.json(body);
		}
	)
	.get(
		"/ledger-check",
		describe({
			response: ledgerCheckRunResponse,
			summary: "The latest check of every balance against its ledger",
		}),
		requireRole("admin"),
		readLimit,
		async (c) => {
			const body: LedgerCheckRun = await latestLedgerCheck();
			return c.json(body);
		}
	)
	.post(
		"/ledger-check/run",
		describe({
			response: ledgerCheckRunResponse,
			summary: "Check every balance against its ledger now",
		}),
		requireRole("admin"),
		idempotent(),
		runLimit,
		async (c) => {
			await runLedgerCheck(c.req.raw.signal);
			const body: LedgerCheckRun = await latestLedgerCheck();
			return c.json(body);
		}
	);
