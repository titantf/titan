// The whole economy for staff (admin+). Mounted at /api/admin by ../admin.ts.
//
//   GET  /economy?range&currency&country                 held, flows, countries, top holders
//   POST /economy/snapshot                               read every profile now
//   GET  /economy/ledger?currency&kind&from&to&cursor    every player's rows, newest first
//   GET  /economy/ledger/chart?currency&from&to&timezone in, out and supply per day
//   GET  /economy/ledger/csv?currency&kind&from&to       every player's rows as one CSV file
//   GET  /economy/countries/:country/ledger[/chart|/csv] the same for one country
//
// Each player's own ledger stays at /ledger/:id (./ledger.ts).
import { ECONOMY_RANGES, type EconomyOverview } from "@hype/contracts/economy";
import { LEDGER_CURRENCIES, type LedgerChart } from "@hype/contracts/ledger";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	economyOverview,
	takeEconomySnapshot,
} from "../../services/commerce/economy";
import {
	economyChart,
	listEconomyLedger,
} from "../../services/commerce/economy-ledger";
import {
	describeLedgerCsv,
	ledgerCsvQuerySchema,
	sendLedgerCsv,
} from "../commerce/ledger-csv";
import {
	ledgerChartQuerySchema,
	ledgerChartResponse,
	ledgerQuerySchema,
	ledgerResponse,
} from "../commerce/ledger-schemas";

const currency = z.enum(LEDGER_CURRENCIES);
const countryName = z.string().trim().min(1).max(80);

const overviewQuery = z.object({
	country: countryName.optional(),
	currency: currency.default("credits"),
	range: z.enum(ECONOMY_RANGES).default("7d"),
});

const countryParam = z.object({ country: countryName });

const amountsOf = z.object({
	in: z.number(),
	net: z.number(),
	out: z.number(),
});

const overviewResponse = z.object({
	countries: z.array(
		amountsOf.extend({
			country: z.string(),
			players: z.number(),
			total: z.number(),
		})
	),
	country: z.string().nullable(),
	currency,
	flows: amountsOf.extend({
		entries: z.number(),
		groups: z.array(amountsOf.extend({ group: z.string() })),
		players: z.number(),
		reasons: z.array(
			amountsOf.extend({
				entries: z.number(),
				group: z.string(),
				reason: z.string(),
				text: z.string(),
			})
		),
	}),
	from: z.string().nullable(),
	holdings: z.array(
		z.object({ currency, holders: z.number(), total: z.number() })
	),
	players: z.number(),
	range: z.enum(ECONOMY_RANGES),
	snapshotAt: z.string(),
	top: z.array(
		z.object({
			avatar: z.string(),
			balance: z.number(),
			country: z.string(),
			name: z.string(),
			steamId: z.string(),
			userId: z.string(),
		})
	),
});

const snapshotResponse = z.object({
	countries: z.number(),
	snapshotAt: z.string(),
	tookMs: z.number(),
});

/** Pages, charts and the CSV download share this limit. */
const readLimit = rateLimit({
	key: "admin.economy",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

/** A snapshot reads every profile: twice a minute is plenty. */
const snapshotLimit = rateLimit({
	key: "admin.economy-snapshot",
	max: 2,
	store: "memory",
	windowMs: 60_000,
});

const RANGE_ERROR = [{ code: "INVALID_RANGE", status: 400 }];

export const economyAdminRoutes = new Hono<AppEnv>()
	.get(
		"/economy",
		describe({
			response: overviewResponse,
			summary: "What every player holds, by country, and where it moved",
		}),
		requireRole("admin"),
		readLimit,
		validate("query", overviewQuery),
		async (c) => {
			const body: EconomyOverview = await economyOverview(c.req.valid("query"));
			return c.json(body);
		}
	)
	.post(
		"/economy/snapshot",
		describe({
			response: snapshotResponse,
			summary: "Read every player's balances now",
		}),
		requireRole("admin"),
		idempotent(),
		snapshotLimit,
		async (c) => {
			const snapshot = await takeEconomySnapshot();
			return c.json({
				countries: snapshot.countries.length,
				snapshotAt: snapshot.takenAt.toISOString(),
				tookMs: snapshot.tookMs,
			});
		}
	)
	.get(
		"/economy/ledger",
		describe({
			errors: RANGE_ERROR,
			response: ledgerResponse,
			summary: "Every player's XP and wallet rows, newest first",
		}),
		requireRole("admin"),
		readLimit,
		validate("query", ledgerQuerySchema),
		async (c) => c.json(await listEconomyLedger(c.req.valid("query")))
	)
	.get(
		"/economy/ledger/csv",
		describeLedgerCsv("Every player's XP and wallet rows as CSV"),
		requireRole("admin"),
		readLimit,
		validate("query", ledgerCsvQuerySchema),
		(c) =>
			sendLedgerCsv(
				c,
				c.req.valid("query"),
				(query) => listEconomyLedger(query),
				"economy"
			)
	)
	.get(
		"/economy/ledger/chart",
		describe({
			errors: RANGE_ERROR,
			response: ledgerChartResponse,
			summary: "Everything held, in and out per day for one currency",
		}),
		requireRole("admin"),
		readLimit,
		validate("query", ledgerChartQuerySchema),
		async (c) => {
			const body: LedgerChart = await economyChart(c.req.valid("query"));
			return c.json(body);
		}
	)
	.get(
		"/economy/countries/:country/ledger",
		describe({
			errors: RANGE_ERROR,
			response: ledgerResponse,
			summary: "One country's XP and wallet rows, newest first",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", countryParam),
		validate("query", ledgerQuerySchema),
		async (c) =>
			c.json(
				await listEconomyLedger(
					c.req.valid("query"),
					c.req.valid("param").country
				)
			)
	)
	.get(
		"/economy/countries/:country/ledger/csv",
		describeLedgerCsv("One country's XP and wallet rows as CSV"),
		requireRole("admin"),
		readLimit,
		validate("param", countryParam),
		validate("query", ledgerCsvQuerySchema),
		(c) => {
			const { country } = c.req.valid("param");
			return sendLedgerCsv(
				c,
				c.req.valid("query"),
				(query) => listEconomyLedger(query, country),
				country
			);
		}
	)
	.get(
		"/economy/countries/:country/ledger/chart",
		describe({
			errors: RANGE_ERROR,
			response: ledgerChartResponse,
			summary: "One country's holdings, in and out per day for one currency",
		}),
		requireRole("admin"),
		readLimit,
		validate("param", countryParam),
		validate("query", ledgerChartQuerySchema),
		async (c) => {
			const body: LedgerChart = await economyChart(
				c.req.valid("query"),
				c.req.valid("param").country
			);
			return c.json(body);
		}
	);
