// What the server tells the table of a live trade (#535) before every press:
// who stopped reporting, whether time is up, and what is not true any more
// (an item that was sold elsewhere, credits that were spent, a new tax).
// `settled` is pure; `loadFacts` reads what it needs.
import { applyTrade } from "@hype/contracts/live-trade-machine";
import {
	isLive,
	SEATS,
	type Seat,
	type TradeAction,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import { InventoryItemModel } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { isBroken } from "../inventory/broken";

import type { Id } from "./common";
import { type Looks, loadLooks, remembered } from "./live-trade-looks";
import type { TableRow } from "./live-trade-store";
import { tradeTaxPercent } from "./trade-tax";

/** A page that reports nothing for this long has left the table. */
export const SILENT_MS = 20_000;
/** A page in the background: browsers let its timer run once a minute. */
export const SILENT_AWAY_MS = 90_000;

export interface TableFacts {
	/** What each player can spend. */
	balances: Record<Seat, { credits: number; gems: number }>;
	/** How the items on the table look now. */
	looks: Looks;
	/** Items on the table their owner cannot give any more. */
	missing: ReadonlySet<string>;
	/** The trade tax now. */
	taxPercent: number;
}

const balanceOf = async (userId: Id) => {
	const found = await getBalances(userId);
	return { credits: found?.credits ?? 0, gems: found?.gems ?? 0 };
};

export async function loadFacts(row: TableRow): Promise<TableFacts> {
	const { blu, red } = row.state.sides;
	const ids = [...red.items, ...blu.items];
	const [owned, looks, redBalance, bluBalance, taxPercent] = await Promise.all([
		ids.length === 0
			? []
			: InventoryItemModel.find(
					{ _id: { $in: ids } },
					{ userId: 1, "weapon.brokenAt": 1 }
				).lean(),
		loadLooks(ids),
		balanceOf(row.redId),
		balanceOf(row.bluId),
		tradeTaxPercent(),
	]);
	const owners = new Map(
		owned
			.filter((one) => !isBroken(one))
			.map((one) => [String(one._id), String(one.userId)])
	);
	const missing = new Set([
		...red.items.filter((id) => owners.get(id) !== String(row.redId)),
		...blu.items.filter((id) => owners.get(id) !== String(row.bluId)),
	]);
	return {
		balances: { blu: bluBalance, red: redBalance },
		looks,
		missing,
		taxPercent,
	};
}

const NOTHING = { blu: { credits: 0, gems: 0 }, red: { credits: 0, gems: 0 } };

/** Applies what the server found out. A refusal leaves the table as it is. */
export function tell(
	state: TradeState,
	action: TradeAction,
	now: number
): TradeState {
	const result = applyTrade(state, action, now, {
		balances: NOTHING,
		items: {},
	});
	return result.ok ? result.state : state;
}

/** Players whose page went silent leave from the moment it did. */
function leaveSilent(row: TableRow, now: number): TradeState {
	let { state } = row;
	// The invited player owes nothing yet; the inviter has to stay.
	const watched: readonly Seat[] = state.phase === "invited" ? ["red"] : SEATS;
	for (const seat of watched) {
		const limit =
			state.sides[seat].presence === "away" ? SILENT_AWAY_MS : SILENT_MS;
		const left = row.seen[seat].getTime() + limit;
		if (left <= now) {
			state = tell(state, { seat, type: "disconnect" }, left);
		}
	}
	return state;
}

const hasCurrency = (state: TradeState) =>
	SEATS.some((s) => state.sides[s].credits > 0 || state.sides[s].gems > 0);

export interface SettledTable {
	looks: Looks;
	state: TradeState;
	taxPercent: number;
}

/** The table as it really is now. The same `state` when nothing changed. */
export function settled(
	row: TableRow,
	now: number,
	facts: TableFacts | null
): SettledTable {
	let state = tell(leaveSilent(row, now), { type: "tick" }, now);
	if (!(facts && isLive(state))) {
		return { looks: row.looks, state, taxPercent: row.taxPercent };
	}
	for (const itemId of facts.missing) {
		state = tell(state, { itemId, type: "item_unavailable" }, now);
	}
	let { looks } = row;
	for (const itemId of SEATS.flatMap((seat) => state.sides[seat].items)) {
		const look = remembered(looks[itemId], facts.looks[itemId]);
		if (look === null) {
			state = tell(state, { itemId, type: "item_changed" }, now);
		}
		if (look !== looks[itemId]) {
			looks = { ...looks, [itemId]: look ?? facts.looks[itemId] ?? "" };
		}
	}
	for (const seat of SEATS) {
		const balance = facts.balances[seat];
		state = tell(state, { ...balance, seat, type: "balance" }, now);
	}
	if (facts.taxPercent !== row.taxPercent && hasCurrency(state)) {
		state = tell(state, { type: "terms_changed" }, now);
	}
	return { looks, state, taxPercent: facts.taxPercent };
}

/** `settled` with what the database says now. */
export async function settleNow(row: TableRow, now: number) {
	const facts = isLive(row.state) ? await loadFacts(row) : null;
	return settled(row, now, facts);
}

/** Whether `settled` found something the stored table does not say. */
export const isChanged = (row: TableRow, next: SettledTable): boolean =>
	next.state !== row.state ||
	next.taxPercent !== row.taxPercent ||
	next.looks !== row.looks;
