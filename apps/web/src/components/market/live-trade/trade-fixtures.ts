// Shared fixtures of the state machine tests: two small inventories and
// helpers that apply an action or name the reason it was refused.
import type {
	TradeAction,
	TradeContext,
	TradeError,
	TradeState,
} from "./trade-machine";
import { applyTrade, createTrade } from "./trade-machine";

export const T0 = 1_000_000;

export const CTX: TradeContext = {
	balances: {
		blu: { credits: 900, gems: 15 },
		red: { credits: 4200, gems: 120 },
	},
	items: {
		b1: { owner: "blu", tradable: true },
		b2: { owner: "blu", tradable: true },
		medal: { owner: "red", tradable: false },
		r1: { owner: "red", tradable: true },
		r2: { owner: "red", tradable: true },
	},
};

/** Applies `action` and fails the test when the machine refuses it. */
export function must(
	state: TradeState,
	action: TradeAction,
	at: number
): TradeState {
	const result = applyTrade(state, action, at, CTX);
	if (!result.ok) {
		throw new Error(`${action.type} refused: ${result.error}`);
	}
	return result.state;
}

export function refused(
	state: TradeState,
	action: TradeAction,
	at: number
): TradeError | null {
	const result = applyTrade(state, action, at, CTX);
	return result.ok ? null : result.error;
}

export const open = () =>
	must(createTrade(T0), { seat: "blu", type: "accept" }, T0);

/** Both sides have one item down; nobody is ready. */
export const dealt = () => {
	let s = must(open(), { itemId: "r1", seat: "red", type: "add_item" }, T0);
	s = must(s, { itemId: "b1", seat: "blu", type: "add_item" }, T0);
	return s;
};

/** Both pressed Ready at `at`: the final review runs. */
export const inReview = (at = T0) => {
	let s = dealt();
	s = must(s, { seat: "red", type: "ready", version: s.version }, at);
	return must(s, { seat: "blu", type: "ready", version: s.version }, at);
};
