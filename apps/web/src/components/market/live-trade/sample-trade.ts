// The preview's trades: every `?state=` of /live-trade-preview is built by
// playing real actions through the state machine, so no sample state can be
// one the rules do not allow.
import type { Script, Sim } from "./partner-script";
import { act, buildTimeline, say } from "./partner-script";
import {
	SAMPLE_PARTNER_BALANCE,
	SAMPLE_VIEWER_BALANCE,
	samplePartner,
	samplePartnerItems,
	sampleViewer,
	sampleViewerItems,
} from "./sample-items";
import type { TradeAction, TradeContext } from "./trade-machine";
import {
	createTrade,
	GONE_GRACE_MS,
	IDLE_TIMEOUT_MS,
	INVITE_TTL_MS,
	REVIEW_COUNTDOWN_MS,
} from "./trade-machine";
import type { LiveTradeSession, Seat } from "./types";
import { otherSeat } from "./types";

export const SAMPLE_STATES = [
	"play",
	"start",
	"waiting",
	"incoming",
	"empty",
	"table",
	"ready",
	"swap",
	"cleared",
	"uneven",
	"review",
	"confirm",
	"done",
	"declined",
	"expired",
	"cancelled",
	"left",
	"gone",
	"timeout",
	"item-gone",
	"signed-out",
] as const;
export type SampleState = (typeof SAMPLE_STATES)[number];

export interface SampleTrade {
	script: Script;
	session: LiveTradeSession;
	sim: Sim;
}

type Beat = [secondsAgo: number, who: "me" | "them" | "system", what: What];
type What =
	| { say: string }
	| { add: string }
	| { remove: string }
	| { credits: number }
	| { gems: number }
	| { presence: "here" | "picking" | "typing" | "away" }
	| { gone: string }
	| "accept"
	| "decline"
	| "cancel"
	| "ready"
	| "confirm"
	| "disconnect"
	| "tick";

function toAction(
	what: Exclude<What, { say: string }>,
	seat: Seat,
	version: number
): TradeAction {
	if (typeof what === "string") {
		return what === "ready" || what === "confirm"
			? { seat, type: what, version }
			: ({ seat, type: what } as TradeAction);
	}
	if ("add" in what) {
		return { itemId: what.add, seat, type: "add_item" };
	}
	if ("remove" in what) {
		return { itemId: what.remove, seat, type: "remove_item" };
	}
	if ("credits" in what) {
		return { amount: what.credits, seat, type: "set_credits" };
	}
	if ("gems" in what) {
		return { amount: what.gems, seat, type: "set_gems" };
	}
	if ("gone" in what) {
		return { itemId: what.gone, type: "item_unavailable" };
	}
	return { presence: what.presence, seat, type: "presence" };
}

const OPENING: Beat[] = [
	[96, "them", "accept"],
	[90, "me", { add: "v-crown" }],
	[84, "them", { add: "p-show" }],
	[80, "them", { say: "hi! is the crown trail still up?" }],
	[74, "me", { say: "yes. what do you have for it?" }],
	[66, "me", { add: "v-key-1" }],
	[58, "them", { add: "p-bolt" }],
	[40, "them", { credits: 250 }],
	[36, "them", { say: "I can add $2.50 on top" }],
];
/** Mid-trade: they just took one item back and put another down. */
const TABLE: Beat[] = [
	...OPENING,
	[9, "them", { say: "hm wait, I need that one for a set" }],
	[3, "them", { remove: "p-bolt" }],
	[1.5, "them", { add: "p-respawn" }],
	[1, "them", { presence: "picking" }],
];
const SETTLED: Beat[] = [
	...OPENING,
	[30, "them", { remove: "p-bolt" }],
	[26, "them", { add: "p-respawn" }],
];
const REVIEW: Beat[] = [...SETTLED, [14, "them", "ready"]];
/** The same beats, `seconds` earlier. */
const earlier = (beats: Beat[], seconds: number): Beat[] =>
	beats.map(([ago, who, what]) => [ago + seconds, who, what]);
const GRACE_S = GONE_GRACE_MS / 1000;
const IDLE_S = IDLE_TIMEOUT_MS / 1000;

const BEATS: Partial<Record<SampleState, Beat[]>> = {
	cancelled: [...TABLE, [0, "them", "cancel"]],
	cleared: [
		...SETTLED,
		[12, "me", "ready"],
		[2, "them", { remove: "p-show" }],
		[1.5, "them", { add: "p-show-rare" }],
	],
	confirm: [
		...REVIEW,
		[REVIEW_COUNTDOWN_MS / 1000 + 4, "me", "ready"],
		[2, "them", "confirm"],
	],
	declined: [[0, "them", "decline"]],
	done: [
		...REVIEW,
		[REVIEW_COUNTDOWN_MS / 1000 + 6, "me", "ready"],
		[3, "them", "confirm"],
		[0, "me", "confirm"],
	],
	empty: [[2, "them", "accept"]],
	expired: [[0, "system", "tick"]],
	gone: [
		...earlier(SETTLED, GRACE_S),
		[GRACE_S, "them", "disconnect"],
		[0, "system", "tick"],
	],
	"item-gone": [
		...REVIEW,
		[4, "me", "ready"],
		[0, "system", { gone: "p-show" }],
	],
	left: [...SETTLED, [22, "them", "disconnect"]],
	ready: [...SETTLED, [2, "me", "ready"]],
	review: [...REVIEW, [2, "me", "ready"]],
	swap: SETTLED,
	table: TABLE,
	timeout: [...earlier(SETTLED, IDLE_S), [0, "system", "tick"]],
	uneven: [
		[60, "them", "accept"],
		[40, "me", { add: "v-skull" }],
		[30, "me", { add: "v-saxxy" }],
		[20, "them", { say: "trust me, the gift is worth a lot" }],
		[2, "them", { add: "p-gift" }],
	],
	waiting: [],
};

/** How long ago each trade was made, when it is not the default 100 s. */
const STARTED_AGO: Partial<Record<SampleState, number>> = {
	declined: 9,
	expired: INVITE_TTL_MS / 1000,
	incoming: 14,
	play: 0,
	gone: GRACE_S + 100,
	timeout: IDLE_S + 100,
	waiting: 2,
};

/** States where the other player still has their whole script to play. */
const SCRIPTED: SampleState[] = ["play", "waiting", "incoming", "empty"];

function context(you: Seat): TradeContext {
	const them = otherSeat(you);
	const items: TradeContext["items"] = {};
	for (const entry of sampleViewerItems()) {
		items[entry.inventoryItemId] = { owner: you, tradable: entry.tradable };
	}
	for (const entry of samplePartnerItems()) {
		items[entry.inventoryItemId] = { owner: them, tradable: entry.tradable };
	}
	return {
		balances: {
			[you]: SAMPLE_VIEWER_BALANCE,
			[them]: SAMPLE_PARTNER_BALANCE,
		} as TradeContext["balances"],
		items,
	};
}

/** The sample trade for `state` as it stands at `now`. */
export function sampleTrade(
	now: number,
	state: SampleState,
	seed = 7
): SampleTrade {
	// In "incoming" the viewer is the invited player, on BLU.
	const you: Seat = state === "incoming" ? "blu" : "red";
	const them = otherSeat(you);
	const ctx = context(you);
	const inventory = sampleViewerItems();
	const items: LiveTradeSession["items"] = {};
	for (const entry of [...inventory, ...samplePartnerItems()]) {
		items[entry.inventoryItemId] = entry;
	}
	const players = {
		[you]: sampleViewer(now),
		[them]: samplePartner(now),
	} as LiveTradeSession["players"];
	const session: LiveTradeSession = {
		balance: SAMPLE_VIEWER_BALANCE,
		inventory,
		items,
		players,
		ref: "LT-4821",
		you,
	};
	const script: Script = {
		ctx,
		partner: them,
		swap: state === "swap" ? { add: "p-show-rare", remove: "p-show" } : null,
		timeline: SCRIPTED.includes(state)
			? buildTimeline(seed, {
					credits: 250,
					items: ["p-show", "p-bolt", "p-respawn"],
				})
			: [],
	};
	const lobby = state === "start" || state === "signed-out";
	const started = now - (STARTED_AGO[state] ?? 100) * 1000;
	let sim: Sim = {
		messages: [],
		now,
		played: 0,
		swapDone: false,
		trade: lobby ? null : createTrade(started),
	};
	for (const [ago, who, what] of BEATS[state] ?? []) {
		const at = now - ago * 1000;
		const seat = who === "me" ? you : them;
		if (typeof what === "object" && "say" in what) {
			sim = say(sim, seat, what.say, ctx, at);
			continue;
		}
		const before = sim.trade;
		sim = act(sim, toAction(what, seat, before?.version ?? 0), ctx, at);
		if (sim.trade === before && what !== "tick") {
			throw new Error(`Sample "${state}": ${JSON.stringify(what)} was refused`);
		}
	}
	return { script, session, sim: { ...sim, now } };
}
