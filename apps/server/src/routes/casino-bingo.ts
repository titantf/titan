// Work package: casino. Bingo (#220), mounted at /api/casino/bingo before
// /api/casino, behind the 18+ gate of every /api/casino route. Behind the flag
// `bingo`: while it is off every route here answers 404. The rules are in
// @hype/contracts/bingo-rules, the money in ../services/casino/bingo.ts and
// ../services/casino/bingo-draw.ts.
import {
	bingoHistorySchema,
	bingoSeatsSchema,
	bingoVerificationSchema,
	bingoViewSchema,
	buyBingoCardsSchema,
} from "@hype/contracts/bingo";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { requireFlag } from "../lib/flags";
import {
	type AppEnv,
	cacheFor,
	currentUser,
	notFound,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { buyBingoCards } from "../services/casino/bingo";
import {
	getBingo,
	getBingoHistory,
	getOwnBingo,
	verifyBingo,
} from "../services/casino/bingo-views";

const pageQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(50).default(20),
});
const hashQuery = z.object({
	hash: z
		.string()
		.trim()
		.regex(/^[a-f0-9]{64}$/iu, "Invalid hash")
		.transform((hash) => hash.toLowerCase()),
});

const buyLimit = rateLimit({
	key: "casino.bingo.cards",
	max: 20,
	windowMs: 60_000,
});

export const casinoBingoRoutes = new Hono<AppEnv>()
	.use("*", requireFlag("bingo"))
	.get(
		"/",
		describe({
			response: bingoViewSchema,
			summary:
				"The bingo draw: the pot, the numbers that are out and the caller's own cards",
		}),
		async (c) => c.json(await getBingo(c.get("user")?.id ?? null))
	)
	.get(
		"/history",
		describe({
			response: bingoHistorySchema,
			summary: "Bingo draws that are over with their winners, newest first",
		}),
		validate("query", pageQuery),
		async (c) => {
			const { cursor, limit } = c.req.valid("query");
			return c.json(await getBingoHistory(cursor, limit));
		}
	)
	.get(
		"/mine",
		describe({
			response: bingoSeatsSchema,
			summary: "The draws the caller had cards in, and what they won",
		}),
		requireUser,
		validate("query", pageQuery),
		async (c) => {
			const { cursor, limit } = c.req.valid("query");
			return c.json(await getOwnBingo(currentUser(c).id, cursor, limit));
		}
	)
	.get(
		"/verify",
		describe({
			response: bingoVerificationSchema,
			summary:
				"The seeds and all numbers of a draw that is over, found by its hash",
		}),
		validate("query", hashQuery),
		async (c) => {
			const result = await verifyBingo(c.req.valid("query").hash);
			if (!result) {
				throw notFound("The draw has either not yet ended or does not exist.");
			}
			cacheFor(c, 300);
			return c.json(result);
		}
	)
	.post(
		"/cards",
		describe({
			errors: [
				{ code: "CARD_LIMIT", status: 400 },
				{ code: "INSUFFICIENT", status: 400 },
				{ code: "CARDS_CHANGED", status: 409 },
				{ code: "CLOSED", status: 409 },
				{ code: "TABLE_FULL", status: 409 },
			],
			response: bingoViewSchema,
			summary:
				"Get cards for the open bingo draw; the first card is free, the others cost Lucky Coins",
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("json", buyBingoCardsSchema),
		async (c) => {
			const { id } = currentUser(c);
			await buyBingoCards(id, c.req.valid("json"));
			return c.json(await getBingo(id));
		}
	);
