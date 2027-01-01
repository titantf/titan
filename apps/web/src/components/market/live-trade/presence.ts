// What the viewer is doing at the table, for the other player ("is typing",
// "is picking items", "is away"). An area of the page says what being busy in
// it means with `data-trade-presence`.
import {
	LIVE_TRADE_BEAT_MS,
	type LiveTradeBeatBody,
} from "@hype/contracts/live-trades";

export type OwnPresence = LiveTradeBeatBody["presence"];

/** This long after the last touch or key the player is only "here" again. */
export const BUSY_MS = 6000;

export interface LastBusy {
	at: number;
	doing: "picking" | "typing";
}

export function presenceOf(
	hidden: boolean,
	busy: LastBusy | null,
	now: number
): OwnPresence {
	if (hidden) {
		return "away";
	}
	return busy && now - busy.at < BUSY_MS ? busy.doing : "here";
}

/** A tab in view says so with every report: one it missed does not count. */
const OTHER_TAB_MS = LIVE_TRADE_BEAT_MS * 2.5;

/**
 * Whether this hidden tab leaves the word to another one: the viewer has the
 * same table in view there (it said so at `seenAt`), so they are not away.
 */
export const isInOtherTab = (
	hidden: boolean,
	seenAt: number | null,
	now: number
): boolean => hidden && seenAt !== null && now - seenAt < OTHER_TAB_MS;

/** The busy area `target` is in, if any. */
export function busyIn(target: EventTarget | null): LastBusy["doing"] | null {
	const area =
		target instanceof Element
			? target.closest<HTMLElement>("[data-trade-presence]")
			: null;
	const doing = area?.dataset.tradePresence;
	return doing === "picking" || doing === "typing" ? doing : null;
}
