// Work package: market. The auction house (#535), mounted at
// /api/market/auctions before /api/market. Behind two flags:
// `auctions` for what players put up and `houseAuctions` for Titan's own. While
// both are off every route here answers 404; while one is, its auctions are not
// listed and answer 404 (auction-kinds.ts), except for a test between the two
// test accounts. Business logic lives in
// ../../services/market: auctions.ts (writes), auction-close.ts (the end) and
// auction-views.ts (reads). Everything that moves credits or items needs a
// session, is rate limited and idempotent.
import {
	type Auction,
	type AuctionDetail,
	type AuctionList,
	auctionDetailSchema,
	auctionListSchema,
	auctionSchema,
	placeBidSchema,
	startAuctionSchema,
} from "@hype/contracts/auctions";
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
import {
	assertAuctionOpen,
	openAuctionKinds,
	startsTestAuction,
} from "../../services/market/auction-kinds";
import {
	auctionDetail,
	auctionView,
	listAuctions,
} from "../../services/market/auction-views";
import {
	cancelAuction,
	placeBid,
	startAuction,
} from "../../services/market/auctions";
import { parseDollars } from "../../services/market/common";
import { actorOf, idParam } from "./shared";

/** Of its own: a bidding war does not use up the limit of listings. */
const auctionLimit = rateLimit({
	key: "market.auctions.write",
	max: 30,
	windowMs: 60_000,
});

export const marketAuctionRoutes = new Hono<AppEnv>()
	.use("*", requireFlagOrTester("auctions", "houseAuctions"))
	.get(
		"/",
		describe({
			response: auctionListSchema,
			summary:
				"Running auctions, the next to end first, the Titan auctions that start next, and the caller's own of the last 30 days",
		}),
		async (c) => {
			const viewerId = c.get("user")?.id ?? null;
			const body: AuctionList = await listAuctions(
				viewerId,
				await openAuctionKinds(viewerId)
			);
			return c.json(body);
		}
	)
	.get(
		"/:id",
		describe({
			response: auctionDetailSchema,
			summary: "One auction with its newest bids (bidders are numbers)",
		}),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const viewerId = c.get("user")?.id ?? null;
			await assertAuctionOpen(id, viewerId);
			const body: AuctionDetail = await auctionDetail(id, viewerId);
			return c.json(body);
		}
	)
	.post(
		"/",
		describe({
			errors: [
				{ code: "BUYOUT_TOO_LOW", status: 400 },
				{ code: "DELETION_STARTED", status: 409 },
				{ code: "INVALID_DURATION", status: 400 },
				{ code: "NOT_TRADABLE", status: 409 },
				{ code: "PRICE_TOO_HIGH", status: 400 },
				{ code: "PRICE_TOO_LOW", status: 400 },
				{ code: "SHELVES_FULL", status: 409 },
			],
			response: auctionSchema,
			status: 201,
			summary:
				"Put an inventory item up for auction (prices in dollars); it is held until the end",
		}),
		requireFlagOrTester("auctions"),
		requireUser,
		auctionLimit,
		idempotent(),
		validate("json", startAuctionSchema),
		async (c) => {
			const { buyout, durationMs, inventoryItemId, startPrice } =
				c.req.valid("json");
			const auction = await startAuction(actorOf(c), {
				buyout: buyout === "" ? null : parseDollars(buyout),
				durationMs,
				inventoryItemId,
				startPrice: parseDollars(startPrice),
				test: await startsTestAuction(currentUser(c).id),
			});
			const body: Auction = await auctionView(auction, currentUser(c).id);
			return c.json(body, 201);
		}
	)
	.post(
		"/:id/bids",
		describe({
			errors: [
				{ code: "AUCTION_ENDED", status: 409 },
				{ code: "BID_REFUSED", status: 403 },
				{ code: "BID_TOO_LOW", status: 409 },
				{ code: "DELETION_STARTED", status: 409 },
				{ code: "NOT_STARTED", status: 409 },
				{ code: "OWN_AUCTION", status: 403 },
			],
			response: auctionSchema,
			summary:
				'Bid (amount in dollars): it is held until a higher bid; at "buy now" it wins at once',
		}),
		requireUser,
		auctionLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", placeBidSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await assertAuctionOpen(id, currentUser(c).id);
			const auction = await placeBid(
				actorOf(c),
				id,
				parseDollars(c.req.valid("json").amount)
			);
			const body: Auction = await auctionView(auction, currentUser(c).id);
			return c.json(body);
		}
	)
	.post(
		"/:id/cancel",
		describe({
			errors: [
				{ code: "AUCTION_ENDED", status: 409 },
				{ code: "HAS_BIDS", status: 409 },
			],
			response: auctionSchema,
			summary: "Cancel own auction while nobody has bid (the item returns)",
		}),
		requireFlagOrTester("auctions"),
		requireUser,
		auctionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			await assertAuctionOpen(id, currentUser(c).id);
			const auction = await cancelAuction(actorOf(c), id);
			const body: Auction = await auctionView(auction, currentUser(c).id);
			return c.json(body);
		}
	);
