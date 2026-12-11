// The other player of the preview, played by a script: a seeded timeline
// (they put items down, talk, change their mind, add credits) and a few
// reactions (accept the invite, press Ready, confirm). Pure: `advance` moves
// the whole preview to a new time, so the same seed plays the same trade.
import type { TradeAction, TradeContext, TradeState } from "./trade-machine";
import {
	applyTrade,
	confirmOpensIn,
	isEmptyTrade,
	REVIEW_COUNTDOWN_MS,
} from "./trade-machine";
import type { Seat, TradeMessage } from "./types";
import { otherSeat } from "./types";

export type PartnerStep =
	| { do: "add" | "remove"; itemId: string }
	| { amount: number; do: "credits" }
	| { do: "say"; text: string }
	| { do: "presence"; presence: "here" | "picking" | "typing" | "away" };

export interface TimedStep {
	/** Milliseconds after the table opened. */
	at: number;
	step: PartnerStep;
}

export interface Script {
	ctx: TradeContext;
	partner: Seat;
	/** Quick-switch demo: after the viewer's Ready, `remove` becomes `add`. */
	swap: { add: string; remove: string } | null;
	timeline: TimedStep[];
}

/** Everything the preview knows at one moment. */
export interface Sim {
	messages: TradeMessage[];
	now: number;
	/** Timeline steps already played. */
	played: number;
	swapDone: boolean;
	trade: TradeState | null;
}

/** The scripted player accepts an invite after this long. */
export const ACCEPTS_AFTER_MS = 3500;
/** ...presses Ready this long after the table last changed. */
export const READY_AFTER_MS = 4000;
/** ...swaps this long after the viewer's Ready (quick-switch demo). */
export const SWAPS_AFTER_MS = 1600;
/** ...and confirms this long after Confirm unlocks. */
export const CONFIRMS_AFTER_MS = 1400;

/** Small seeded generator (Lehmer): the same seed gives the same script. */
export function seeded(seed: number) {
	let state = (Math.abs(Math.floor(seed)) % 2_147_483_646) + 1;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

const HELLO = [
	"hey, thanks for the invite",
	"hi! is the crown trail still up?",
	"yo, here for the trail",
];
const SECOND_THOUGHTS = [
	"hm wait, I need that one for a set",
	"sorry, taking that one back",
	"actually I want to keep that one",
];
const TOP_UP = [
	"I can add $2.50 on top",
	"adding some credits to even it out",
	"plus a bit of credits, fair?",
];

export interface ScriptCast {
	/** Credits (cents) they add near the end. */
	credits: number;
	/** The item they lead with, the one they take back, and its replacement. */
	items: [first: string, takenBack: string, replacement: string];
}

/**
 * What the other player does once the table opens: about 16 seconds of
 * putting down, talking and changing their mind. The seed picks the lines
 * and stretches or squeezes the pauses.
 */
export function buildTimeline(seed: number, cast: ScriptCast): TimedStep[] {
	const random = seeded(seed);
	const pick = (lines: string[]) =>
		lines[Math.floor(random() * lines.length)] ?? "";
	const [first, takenBack, replacement] = cast.items;
	const beats: [pause: number, step: PartnerStep][] = [
		[700, { do: "presence", presence: "picking" }],
		[1400, { do: "add", itemId: first }],
		[1900, { do: "say", text: pick(HELLO) }],
		[2200, { do: "add", itemId: takenBack }],
		[2400, { do: "presence", presence: "typing" }],
		[1500, { do: "say", text: pick(SECOND_THOUGHTS) }],
		[1100, { do: "remove", itemId: takenBack }],
		[2100, { do: "add", itemId: replacement }],
		[1800, { amount: cast.credits, do: "credits" }],
		[900, { do: "say", text: pick(TOP_UP) }],
		[600, { do: "presence", presence: "here" }],
	];
	let at = 0;
	return beats.map(([pause, step]) => {
		at += Math.round(pause * (0.75 + random() * 0.5));
		return { at, step };
	});
}

const toAction = (step: PartnerStep, seat: Seat): TradeAction | null => {
	switch (step.do) {
		case "add":
			return { itemId: step.itemId, seat, type: "add_item" };
		case "remove":
			return { itemId: step.itemId, seat, type: "remove_item" };
		case "credits":
			return { amount: step.amount, seat, type: "set_credits" };
		case "presence":
			return { presence: step.presence, seat, type: "presence" };
		default:
			return null;
	}
};

/** One trade action in the preview. A refused one changes nothing. */
export function act(
	sim: Sim,
	action: TradeAction,
	ctx: TradeContext,
	at = sim.now
): Sim {
	if (!sim.trade) {
		return sim;
	}
	const result = applyTrade(sim.trade, action, at, ctx);
	return result.ok ? { ...sim, trade: result.state } : sim;
}

/** A chat line from `seat`. It also resets the table's idle clock. */
export function say(
	sim: Sim,
	seat: Seat,
	text: string,
	ctx: TradeContext,
	at = sim.now
): Sim {
	const message: TradeMessage = {
		at,
		id: `m${sim.messages.length + 1}`,
		seat,
		text,
	};
	const next = act(sim, { seat, type: "activity" }, ctx, at);
	return { ...next, messages: [...sim.messages, message] };
}

/** The scripted player does one step. */
export function play(
	sim: Sim,
	step: PartnerStep,
	script: Script,
	at = sim.now
): Sim {
	if (step.do === "say") {
		return say(sim, script.partner, step.text, script.ctx, at);
	}
	const action = toAction(step, script.partner);
	return action ? act(sim, action, script.ctx, at) : sim;
}

/** The quick-switch: one item off, its look-alike on. */
export function playSwap(sim: Sim, script: Script): Sim {
	if (!script.swap) {
		return sim;
	}
	const off = play(sim, { do: "remove", itemId: script.swap.remove }, script);
	const on = play(off, { do: "add", itemId: script.swap.add }, script);
	return { ...on, swapDone: true };
}

/** In review: Confirm has been unlocked long enough for them to press it. */
function confirmsNow(trade: TradeState, seat: Seat, now: number): boolean {
	const since = now - (trade.reviewAt ?? now);
	return (
		!trade.sides[seat].confirmed &&
		confirmOpensIn(trade, now) === 0 &&
		since >= REVIEW_COUNTDOWN_MS + CONFIRMS_AFTER_MS
	);
}

/** What the scripted player does on their own, if anything, at `now`. */
export function reaction(
	sim: Sim,
	script: Script,
	now: number
): "accept" | "confirm" | "ready" | "swap" | null {
	const { trade } = sim;
	if (!trade) {
		return null;
	}
	const me = trade.sides[script.partner];
	const them = trade.sides[otherSeat(script.partner)];
	if (trade.phase === "invited") {
		return script.partner === "blu" && now - trade.createdAt >= ACCEPTS_AFTER_MS
			? "accept"
			: null;
	}
	if (me.presence === "gone") {
		return null;
	}
	if (trade.phase === "review") {
		return confirmsNow(trade, script.partner, now) ? "confirm" : null;
	}
	if (trade.phase !== "open" || sim.played < script.timeline.length) {
		return null;
	}
	const quiet = now - trade.lastActivityAt;
	if (script.swap && !sim.swapDone) {
		// They wait for the viewer's Ready, then switch the item.
		return them.ready && quiet >= SWAPS_AFTER_MS ? "swap" : null;
	}
	return !(me.ready || isEmptyTrade(trade)) && quiet >= READY_AFTER_MS
		? "ready"
		: null;
}

/** Moves the preview to `now`: time limits, due timeline steps, reactions. */
export function advance(sim: Sim, now: number, script: Script): Sim {
	let next: Sim = act({ ...sim, now }, { type: "tick" }, script.ctx, now);
	const opened = next.trade?.events.find((e) => e.kind === "joined")?.at;
	while (opened !== undefined && next.played < script.timeline.length) {
		const due = script.timeline[next.played];
		if (!due || opened + due.at > now) {
			break;
		}
		next = play(next, due.step, script, opened + due.at);
		next = { ...next, played: next.played + 1 };
	}
	const move = reaction(next, script, now);
	const seat = script.partner;
	const version = next.trade?.version ?? 0;
	switch (move) {
		case "accept":
			return act(next, { seat, type: "accept" }, script.ctx);
		case "ready":
			return act(next, { seat, type: "ready", version }, script.ctx);
		case "confirm":
			return act(next, { seat, type: "confirm", version }, script.ctx);
		case "swap":
			return playSwap(next, script);
		default:
			return next;
	}
}
