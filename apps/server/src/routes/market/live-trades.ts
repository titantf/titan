// Work package: market. Live trades (#535), mounted at
// /api/market/live-trades before /api/market and behind the flag
// `liveTrades`: off = every route here answers 404, except to the two test
// accounts, who then trade with each other only. Business logic lives in
// ../../services/market: live-trades.ts (what players do), live-trade-invite.ts,
// live-trade-swap.ts (the end) and live-trade-views.ts (reads). A table is
// only ever shown to its two players. Every write is limited, and every press
// is safe to repeat (`idempotent`, plus the table's own rules).
import {
	type LiveTrade,
	type LiveTradeBeatAnswer,
	type LiveTradeCandidates,
	type LiveTradeCreated,
	type LiveTradeInventory,
	type LiveTradeStatus,
	liveTradeActionSchema,
	liveTradeBeatAnswerSchema,
	liveTradeBeatSchema,
	liveTradeCandidatesSchema,
	liveTradeCreatedSchema,
	liveTradeInventorySchema,
	liveTradeInviteSchema,
	liveTradeMessageSchema,
	liveTradeSchema,
	liveTradeStatusSchema,
} from "@hype/contracts/live-trades";
import { Hono } from "hono";

import { requireFlagOrTester } from "../../lib/flags";
import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { MarketError } from "../../services/market/common";
import {
	assertTableOpen,
	liveTradeAccess,
} from "../../services/market/live-trade-access";
import { inviteToTrade } from "../../services/market/live-trade-invite";
import {
	liveTradeCandidates,
	liveTradeStatus,
	ownInventory,
	readTable,
	tableView,
} from "../../services/market/live-trade-views";
import {
	actAtTable,
	beatAtTable,
	sayAtTable,
} from "../../services/market/live-trades";
import { assertMayPost } from "../tf2-trading/may-post";
import { actorOf, idParam } from "./shared";

const inviteLimit = rateLimit({
	key: "market.live-trades.invite",
	max: 10,
	windowMs: 60_000,
});
const pressLimit = rateLimit({
	key: "market.live-trades.press",
	max: 120,
	windowMs: 60_000,
});
const chatLimit = rateLimit({
	key: "market.live-trades.chat",
	max: 30,
	windowMs: 60_000,
});
/** Two open tabs that report every five seconds, and every change between. */
const beatLimit = rateLimit({
	key: "market.live-trades.beat",
	max: 120,
	windowMs: 60_000,
});

const notFound = () =>
	new MarketError(
		404,
		"NOT_FOUND",
		"This trade does not exist, or you are not part of it."
	);

/** The table as its player sees it; anybody else gets a 404. */
function shown(view: LiveTrade | null): LiveTrade {
	if (!view) {
		throw notFound();
	}
	return view;
}

export const liveTradeRoutes = new Hono<AppEnv>()
	.use("*", requireFlagOrTester("liveTrades"))
	.get(
		"/",
		describe({
			response: liveTradeStatusSchema,
			summary: "The caller's open table and the invites they can answer",
		}),
		requireUser,
		async (c) => {
			const { id } = currentUser(c);
			const body: LiveTradeStatus = await liveTradeStatus(
				id,
				new Date(),
				await liveTradeAccess(id)
			);
			return c.json(body);
		}
	)
	.get(
		"/players",
		describe({
			response: liveTradeCandidatesSchema,
			summary: "Friends and earlier trade partners who are on Titan now",
		}),
		requireUser,
		async (c) => {
			const { id } = currentUser(c);
			const body: LiveTradeCandidates = await liveTradeCandidates(
				id,
				new Date(),
				await liveTradeAccess(id)
			);
			return c.json(body);
		}
	)
	.get(
		"/inventory",
		describe({
			response: liveTradeInventorySchema,
			summary: "The caller's items for the table, with estimated values",
		}),
		requireUser,
		async (c) => {
			const body: LiveTradeInventory = await ownInventory(currentUser(c).id);
			return c.json(body);
		}
	)
	.get(
		"/:id",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: liveTradeSchema,
			summary: "One table, for its two players only",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			await assertTableOpen(id, currentUser(c).id);
			const body: LiveTrade = shown(await readTable(id, currentUser(c).id));
			return c.json(body);
		}
	)
	.post(
		"/",
		describe({
			errors: [
				{ code: "BLOCKED", status: 403 },
				{ code: "INVITED_OFTEN", status: 409 },
				{ code: "LIVE_TRADE_SEATED", status: 409 },
				{ code: "OFFERS_CLOSED", status: 403 },
				{ code: "PARTNER_NOT_FOUND", status: 404 },
				{ code: "PLAYER_BUSY", status: 409 },
				{ code: "PLAYER_OFFLINE", status: 409 },
				{ code: "SECRET_MISMATCH", status: 403 },
				{ code: "SELF", status: 400 },
			],
			response: liveTradeCreatedSchema,
			status: 201,
			summary:
				"Invite a player (name, SteamID or trade URL) to a live trade; the invite ends after a minute",
		}),
		requireUser,
		inviteLimit,
		idempotent(),
		validate("json", liveTradeInviteSchema),
		async (c) => {
			await assertMayPost(c);
			const { player } = c.req.valid("json");
			const body: LiveTradeCreated = {
				id: await inviteToTrade(
					actorOf(c),
					player,
					await liveTradeAccess(currentUser(c).id)
				),
			};
			return c.json(body, 201);
		}
	)
	.post(
		"/:id/actions",
		describe({
			errors: [
				{ code: "LIVE_TRADE_BUSY", status: 409 },
				{ code: "LIVE_TRADE_CHANGED", status: 409 },
				{ code: "LIVE_TRADE_REFUSED", status: 409 },
				{ code: "LIVE_TRADE_SEATED", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: liveTradeSchema,
			summary:
				"One press at the table: answer the invite, change your side, Ready, Confirm, cancel",
		}),
		requireUser,
		pressLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", liveTradeActionSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await assertTableOpen(id, currentUser(c).id);
			const row = await actAtTable(actorOf(c), id, c.req.valid("json"));
			const body: LiveTrade = shown(await tableView(row, currentUser(c).id));
			return c.json(body);
		}
	)
	.post(
		"/:id/messages",
		describe({
			errors: [
				{ code: "LIVE_TRADE_REFUSED", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: liveTradeSchema,
			summary: "Write to the other player at the table",
		}),
		requireUser,
		chatLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", liveTradeMessageSchema),
		async (c) => {
			await assertMayPost(c);
			const { id } = c.req.valid("param");
			const { text } = c.req.valid("json");
			await assertTableOpen(id, currentUser(c).id);
			const row = await sayAtTable(actorOf(c), id, text);
			const body: LiveTrade = shown(await tableView(row, currentUser(c).id));
			return c.json(body);
		}
	)
	.post(
		"/:id/beat",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: liveTradeBeatAnswerSchema,
			summary:
				"The page reports that the caller is still at the table; answers its newest revision",
		}),
		requireUser,
		beatLimit,
		validate("param", idParam),
		validate("json", liveTradeBeatSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { presence } = c.req.valid("json");
			await assertTableOpen(id, currentUser(c).id);
			const row = await beatAtTable(currentUser(c).id, id, presence);
			const body: LiveTradeBeatAnswer = { now: Date.now(), rev: row.rev };
			return c.json(body);
		}
	);
