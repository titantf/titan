// Live trading (#535): what the players do at a table. Inviting is in
// ./live-trade-invite.ts, the swap at the end in ./live-trade-swap.ts, reads
// in ./live-trade-views.ts.
//
// The rules are one pure state machine (@hype/contracts/live-trade-machine),
// shared with the page. This file gives it what only the server knows: who
// presses, the clock, the inventories and the balances. Nothing on the table
// is held, so before every press the table is compared with the database.
import { applyTrade } from "@hype/contracts/live-trade-machine";
import {
	isLive,
	otherSeat,
	type Seat,
	seated,
	TRADE_ERROR_TEXT,
	type TradeContext,
	type TradeError,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import type {
	LiveTradeActionBody,
	LiveTradeBeatBody,
} from "@hype/contracts/live-trades";
import { LiveTradeModel, mongoose } from "@hype/db";
import { Effect } from "effect";

import { fromPromise } from "../../lib/effect/promise";
import { runPromise } from "../../lib/effect/runtime";
import { now } from "../../lib/effect/services";
import { cleanText } from "../../lib/sanitize";
import { blockRefusal } from "../social/block-checks";

import {
	type Actor,
	type Id,
	isMarketError,
	marketFail,
	type ObjectId,
	toObjectId,
} from "./common";
import {
	isChanged,
	loadFacts,
	settled,
	settleNow,
	type TableFacts,
	tell,
} from "./live-trade-checks";
import { freeSeat, mayAnswer } from "./live-trade-invite";
import { type Looks, loadLooks } from "./live-trade-looks";
import {
	changeTable,
	loadTable,
	saveTable,
	saveTableEffect,
	seatId,
	seatOf,
	type TableChange,
	type TableRow,
	tableBusy,
	tableNotFound,
} from "./live-trade-store";
import { completeTrade, loadParties, paying } from "./live-trade-swap";
import { ownedItems } from "./trade-send";
import { transferAllowedEffect } from "./transfer-guard";

const refuse = (reason: TradeError) =>
	marketFail(409, "LIVE_TRADE_REFUSED", TRADE_ERROR_TEXT[reason], { reason });

const NO_FACTS: TableFacts["balances"] = {
	blu: { credits: 0, gems: 0 },
	red: { credits: 0, gems: 0 },
};

/** The player pressed something, so their page is there again. */
const present = (state: TradeState, seat: Seat, at: number): TradeState =>
	isLive(state) && state.sides[seat].presence === "gone"
		? tell(state, { seat, type: "reconnect" }, at)
		: state;

/** The item is the player's own and may be traded now. */
const mayPutDown = (itemId: string, owner: ObjectId) =>
	ownedItems([itemId], owner, "trade", owner).pipe(
		Effect.catchIf(
			(error) => isMarketError(error) && error.code === "ITEM_UNAVAILABLE",
			() => refuse("not_owner")
		)
	);

/** Neither blocked the other since they sat down. */
const stillTalking = Effect.fnUntraced(function* (row: TableRow, seat: Seat) {
	const blocked = yield* fromPromise(() =>
		blockRefusal(seatId(row, seat), seatId(row, otherSeat(seat)))
	);
	if (blocked) {
		return yield* marketFail(403, "BLOCKED", blocked);
	}
});

/** Before Ready and Confirm: every item, and both players, may trade now. */
const mayTrade = Effect.fnUntraced(function* (
	row: TableRow,
	state: TradeState,
	actor: Actor,
	seat: Seat,
	at: Date
) {
	yield* stillTalking(row, seat);
	const actorId = toObjectId(actor.userId);
	for (const side of [seat, otherSeat(seat)]) {
		yield* ownedItems(
			state.sides[side].items,
			seatId(row, side),
			"trade",
			actorId
		);
	}
	const parties = yield* loadParties(row);
	// A look before the swap, which asks again in its transaction.
	yield* transferAllowedEffect({
		actor,
		creditsFrom: paying(state, parties.red, parties.blu),
		givers: [parties[otherSeat(seat)]],
		kind: "trade",
		now: at,
		session: null,
	});
});

/** The table also remembers how an item looks as it is put down. */
const withLook = async (looks: Looks, itemId: string): Promise<Looks> => ({
	...looks,
	...(await loadLooks([itemId])),
});

/** What else must hold before an action the rules allow. */
const mayAct = Effect.fnUntraced(function* (
	row: TableRow,
	action: LiveTradeActionBody["type"],
	state: TradeState,
	actor: Actor,
	{ at, seat }: { at: Date; seat: Seat }
) {
	if (action === "accept") {
		yield* mayAnswer(row, actor, at);
		yield* freeSeat(actor.userId, at);
	}
	if (action === "ready" || action === "confirm") {
		yield* mayTrade(row, state, actor, seat, at);
	}
});

/** Writes the press; the last Confirm moves everything as well. */
const keep = (
	row: TableRow,
	change: TableChange & { looks: Looks },
	actor: Actor
) =>
	change.state.phase === "completed"
		? completeTrade(
				{ ...row, looks: change.looks, taxPercent: change.taxPercent },
				change.state,
				actor
			)
		: saveTableEffect(row, change);

/** One press at the table. */
export const actAtTableEffect = Effect.fn("market.liveTradeAction")(function* (
	actor: Actor,
	id: Id,
	action: LiveTradeActionBody
) {
	for (let tries = 0; tries < 6; tries += 1) {
		const row = yield* fromPromise(() => loadTable(id));
		const seat = row && seatOf(row, actor.userId);
		if (!(row && seat)) {
			return yield* tableNotFound;
		}
		const at = yield* now;
		const facts = isLive(row.state)
			? yield* fromPromise(() => loadFacts(row))
			: null;
		const before = settled(row, at.getTime(), facts);
		const state = present(before.state, seat, at.getTime());
		const table = { ...before, state };
		let { looks } = before;
		const items: TradeContext["items"] = {};
		if (action.type === "add_item" && isLive(state)) {
			yield* mayPutDown(action.itemId, seatId(row, seat));
			items[action.itemId] = { owner: seat, tradable: true };
			looks = yield* fromPromise(() => withLook(looks, action.itemId));
		}
		const pressed = applyTrade(
			state,
			"version" in action
				? { ...action, seat }
				: seated(action, seat, state.version),
			at.getTime(),
			{ balances: facts?.balances ?? NO_FACTS, items }
		);
		const seen = { at, seat };
		if (!pressed.ok) {
			// The table may still have news (an item that is gone): keep it.
			if (isChanged(row, table)) {
				yield* fromPromise(() => saveTable(row, { ...table, seen }));
			}
			return yield* refuse(pressed.error);
		}
		yield* mayAct(row, action.type, pressed.state, actor, seen);
		const saved = yield* keep(
			row,
			{ looks, seen, state: pressed.state, taxPercent: table.taxPercent },
			actor
		);
		if (saved) {
			return saved;
		}
	}
	return yield* tableBusy;
});

export const actAtTable = (
	actor: Actor,
	id: Id,
	action: LiveTradeActionBody
): Promise<TableRow> => runPromise(actAtTableEffect(actor, id, action));

/** A chat line at the table. */
export const sayAtTableEffect = Effect.fn("market.liveTradeMessage")(function* (
	actor: Actor,
	id: Id,
	input: string
) {
	const text = cleanText(input);
	if (!text) {
		return yield* marketFail(400, "EMPTY", "Write a message.");
	}
	return yield* changeTable(id, (row) =>
		Effect.gen(function* () {
			const seat = seatOf(row, actor.userId);
			if (!seat) {
				return yield* tableNotFound;
			}
			yield* stillTalking(row, seat);
			const at = yield* now;
			const time = at.getTime();
			const table = yield* fromPromise(() => settleNow(row, time));
			const said = applyTrade(
				present(table.state, seat, time),
				{ seat, type: "activity" },
				time,
				{ balances: NO_FACTS, items: {} }
			);
			if (!said.ok) {
				return yield* refuse(said.error);
			}
			return {
				looks: table.looks,
				message: {
					at: time,
					id: String(new mongoose.Types.ObjectId()),
					seat,
					text,
				},
				seen: { at, seat },
				state: said.state,
				taxPercent: table.taxPercent,
			};
		})
	);
});

export const sayAtTable = (
	actor: Actor,
	id: Id,
	text: string
): Promise<TableRow> => runPromise(sayAtTableEffect(actor, id, text));

/**
 * The page reports that the player is still at the table, and what they do.
 * It also moves the table on when time is up or something is gone.
 */
export const beatAtTableEffect = Effect.fn("market.liveTradeBeat")(function* (
	userId: Id,
	id: Id,
	presence: LiveTradeBeatBody["presence"]
) {
	return yield* changeTable(id, (row) =>
		Effect.gen(function* () {
			const seat = seatOf(row, userId);
			if (!seat) {
				return yield* tableNotFound;
			}
			if (!row.open) {
				return null;
			}
			const at = yield* now;
			const time = at.getTime();
			const table = yield* fromPromise(() => settleNow(row, time));
			let state = present(table.state, seat, time);
			if (isLive(state) && state.sides[seat].presence !== presence) {
				state = tell(state, { presence, seat, type: "presence" }, time);
			}
			const next = { ...table, state };
			if (isChanged(row, next)) {
				return { ...next, seen: { at, seat } };
			}
			// Nothing to show the other player: no new revision.
			yield* fromPromise(() =>
				LiveTradeModel.updateOne(
					{ _id: row._id, open: true },
					{ $set: { [`seen.${seat}`]: at } }
				)
			);
			return null;
		})
	);
});

export const beatAtTable = (
	userId: Id,
	id: Id,
	presence: LiveTradeBeatBody["presence"]
): Promise<TableRow> => runPromise(beatAtTableEffect(userId, id, presence));
