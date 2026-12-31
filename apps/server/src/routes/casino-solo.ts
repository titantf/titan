// Work package: casino. Mines, Plinko and Slide (#6313), mounted at
// /api/casino/{mines,plinko,slide} before /api/casino, behind the 18+ gate of
// every /api/casino route. Each game is behind the flag of its name: while it is
// off every route of the game answers 404, except the two that play a round of
// Mines to its end, so nobody is held in one. The rules are in
// @hype/contracts/{mines,plinko,slide,solo}-rules, the money in
// ../services/casino/solo.ts and solo-mines.ts.
import {
	minesCashOutSchema,
	minesRevealSchema,
	minesRoundsSchema,
	minesViewSchema,
	placeMinesBetSchema,
	placePlinkoBetSchema,
	placeSlideBetSchema,
	plinkoRoundsSchema,
	plinkoViewSchema,
	slideRoundsSchema,
	slideViewSchema,
	soloVerificationSchema,
	soloVerifyQuerySchema,
} from "@hype/contracts/solo";
import { SOLO_GAME_NAMES, type SoloGame } from "@hype/contracts/solo-rules";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { type ZodType, z } from "zod";

import { documentFlag, requireFlag } from "../lib/flags";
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
import { describe, type RouteError } from "../lib/route-meta";
import { placeSoloBet } from "../services/casino/solo";
import { cashOutMines, revealMinesTile } from "../services/casino/solo-mines";
import {
	getOwnSoloRounds,
	getSoloHistory,
	getSoloView,
	verifySoloRound,
} from "../services/casino/solo-views";

const pageQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(50).default(20),
});

const BET_ERRORS: RouteError[] = [
	{ code: "BET_LIMIT", status: 400 },
	{ code: "INSUFFICIENT", status: 400 },
	{ code: "CLOSED", status: 409 },
];

/** A round takes a second or two, so these games are played fast. */
const betLimit = (game: SoloGame) =>
	rateLimit({ key: `casino.${game}.bet`, max: 120, windowMs: 60_000 });
/** Up to 24 tiles in a round, and a quick player opens a few every second. */
const revealLimit = rateLimit({
	key: "casino.mines.reveal",
	max: 300,
	windowMs: 60_000,
});
const cashOutLimit = rateLimit({
	key: "casino.mines.cash-out",
	max: 120,
	windowMs: 60_000,
});

/** What the three games have in common: everything that only reads. */
function readRoutes(game: SoloGame, view: ZodType, rounds: ZodType) {
	const name = SOLO_GAME_NAMES[game];
	return new Hono<AppEnv>()
		.get(
			"/",
			describe({
				response: view,
				summary: `${name}: the caller's next round with its hash, the open one and the last ones`,
			}),
			async (c) => c.json(await getSoloView(game, c.get("user")?.id ?? null))
		)
		.get(
			"/history",
			describe({
				response: rounds,
				summary: `Rounds of ${name} that are over, of every player, newest first`,
			}),
			validate("query", pageQuery),
			async (c) => {
				const { cursor, limit } = c.req.valid("query");
				return c.json(await getSoloHistory(game, cursor, limit));
			}
		)
		.get(
			"/mine",
			describe({
				response: rounds,
				summary: `The caller's own rounds of ${name} that are over, newest first`,
			}),
			requireUser,
			validate("query", pageQuery),
			async (c) => {
				const { cursor, limit } = c.req.valid("query");
				return c.json(
					await getOwnSoloRounds(game, currentUser(c).id, cursor, limit)
				);
			}
		)
		.get(
			"/verify",
			describe({
				response: soloVerificationSchema,
				summary: `The seeds of a round of ${name} that is over, found by its number`,
			}),
			validate("query", soloVerifyQuerySchema),
			async (c) => {
				const { number } = c.req.valid("query");
				const result = await verifySoloRound(game, number);
				if (!result) {
					throw notFound(
						"The round has either not yet ended or does not exist."
					);
				}
				cacheFor(c, 300);
				return c.json(result);
			}
		);
}

export const casinoMinesRoutes = new Hono<AppEnv>()
	.use("/reveal/*", documentFlag("mines"))
	.use("/cash-out/*", documentFlag("mines"))
	.post(
		"/reveal",
		describe({
			errors: [{ code: "ROUND_NOT_FOUND", status: 404 }],
			response: minesViewSchema,
			summary:
				"Open a tile of the caller's open round; a mine ends it, and the last gem that can pay cashes it out",
		}),
		requireUser,
		revealLimit,
		idempotent(),
		validate("json", minesRevealSchema),
		async (c) => {
			const { id } = currentUser(c);
			await revealMinesTile(id, c.req.valid("json"));
			return c.json(await getSoloView("mines", id));
		}
	)
	.post(
		"/cash-out",
		describe({
			errors: [{ code: "ROUND_NOT_FOUND", status: 404 }],
			response: minesViewSchema,
			summary:
				"End the caller's open round and take the coins of the gems found so far",
		}),
		requireUser,
		cashOutLimit,
		idempotent(),
		validate("json", minesCashOutSchema),
		async (c) => {
			const { id } = currentUser(c);
			await cashOutMines(id, c.req.valid("json"));
			return c.json(await getSoloView("mines", id));
		}
	)
	.use("*", requireFlag("mines"))
	.post(
		"/bets",
		describe({
			errors: [...BET_ERRORS, { code: "ROUND_OPEN", status: 409 }],
			response: minesViewSchema,
			summary:
				"Bet Lucky Coins on the caller's next round with a number of mines, and open it",
		}),
		requireUser,
		betLimit("mines"),
		idempotent(),
		validate("json", placeMinesBetSchema),
		async (c) => {
			const { id } = currentUser(c);
			await placeSoloBet("mines", id, c.req.valid("json"));
			return c.json(await getSoloView("mines", id));
		}
	)
	.route("/", readRoutes("mines", minesViewSchema, minesRoundsSchema));

export const casinoPlinkoRoutes = new Hono<AppEnv>()
	.use("*", requireFlag("plinko"))
	.post(
		"/bets",
		describe({
			errors: BET_ERRORS,
			response: plinkoViewSchema,
			summary:
				"Bet Lucky Coins on the caller's next round at a risk; the ball falls and pays at once",
		}),
		requireUser,
		betLimit("plinko"),
		idempotent(),
		validate("json", placePlinkoBetSchema),
		async (c) => {
			const { id } = currentUser(c);
			await placeSoloBet("plinko", id, c.req.valid("json"));
			return c.json(await getSoloView("plinko", id));
		}
	)
	.route("/", readRoutes("plinko", plinkoViewSchema, plinkoRoundsSchema));

export const casinoSlideRoutes = new Hono<AppEnv>()
	.use("*", requireFlag("slide"))
	.post(
		"/bets",
		describe({
			errors: BET_ERRORS,
			response: slideViewSchema,
			summary:
				"Bet Lucky Coins on the caller's next round with a target; the reel stops and pays at once",
		}),
		requireUser,
		betLimit("slide"),
		idempotent(),
		validate("json", placeSlideBetSchema),
		async (c) => {
			const { id } = currentUser(c);
			await placeSoloBet("slide", id, c.req.valid("json"));
			return c.json(await getSoloView("slide", id));
		}
	)
	.route("/", readRoutes("slide", slideViewSchema, slideRoundsSchema));
