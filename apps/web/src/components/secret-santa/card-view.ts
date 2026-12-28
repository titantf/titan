// The home card's words for each state of Secret Santa. Plain TypeScript
// (no React), so the states are tested without rendering.

import { fullNumber } from "@hype/contracts/number-format";
import type { SantaState, SantaViewer } from "@hype/contracts/secret-santa";
import type { Route } from "next";

import { countdownText, countdownTo, dayText, stampText } from "./format";

export const SANTA_HREF = "/secret-santa" as Route;

/** One step of the viewer's way through the event, for the card's track. */
export interface SantaStep {
	label: string;
	/** `done` passed, `now` the one the viewer is on, `next` still ahead. */
	state: "done" | "now" | "next";
}

/** What the card says and the one thing it offers. */
export interface SantaCardView {
	/** "signin": the Steam sign-in button, back to the event page. */
	action: { href: Route; label: string } | "signin";
	line: string;
	/** Draw the parcel tied up (the viewer has a gift in or one waiting). */
	sealed: boolean;
	/** A gift is waiting to be opened: the parcel gives a small shake. */
	shake: boolean;
	/** Gift in, matched, opened: empty when the viewer has no gift in. */
	steps: SantaStep[];
}

const players = (n: number) =>
	`${fullNumber(n)} ${n === 1 ? "player has" : "players have"}`;

/** The viewer's track: gift in, matched, then open (or the day it opens). */
export function santaSteps(
	viewer: SantaViewer,
	opensAt: string,
	zone: string
): SantaStep[] {
	const { incoming, outgoing: out, entry } = viewer;
	const giftIn =
		Boolean(incoming) || (out !== null && out.state !== "returned");
	if (!giftIn) {
		return [];
	}
	const matched = Boolean(incoming) || entry?.state === "matched";
	let last: SantaStep = {
		label: `Opens ${dayText(opensAt, zone)}`,
		state: "next",
	};
	if (incoming?.state === "opened") {
		last = { label: "Opened", state: "done" };
	} else if (incoming?.canOpen) {
		last = { label: "Open now", state: "now" };
	}
	return [
		{ label: "Gift in", state: "done" },
		{ label: "Matched", state: matched ? "done" : "now" },
		last,
	];
}

/** What became of the viewer's own gift once it reached its recipient. */
export function givenText({ outgoing, recipient }: SantaViewer): string {
	const name = recipient?.name;
	if (outgoing?.autoDelivered) {
		return name
			? `Your gift was delivered to ${name}.`
			: "Your gift was delivered.";
	}
	return name ? `${name} opened your gift.` : "Your gift was opened.";
}

/** "You opened your gift." plus, once it happened, that the viewer's own gift was opened. */
function openedLine(viewer: SantaViewer): string {
	if (viewer.outgoing?.state !== "opened") {
		return "You opened your gift.";
	}
	const name = viewer.recipient?.name;
	return name
		? `You opened your gift, and ${name} opened yours.`
		: "You opened your gift, and yours was opened too.";
}

type ViewerCard = Omit<SantaCardView, "shake" | "steps">;

/** The card for a signed-in viewer (no shake or steps yet). */
function viewerCard(
	state: SantaState,
	viewer: SantaViewer,
	zone: string
): ViewerCard {
	const event = state.event as NonNullable<SantaState["event"]>;
	const opens = stampText(event.schedule.opensAt, zone);
	const see = { href: SANTA_HREF, label: "See Secret Santa" };
	const { incoming, outgoing: out } = viewer;
	if (incoming?.canOpen) {
		return {
			action: { href: SANTA_HREF, label: "Go to your gift" },
			line: "Your gift is here.",
			sealed: true,
		};
	}
	if (incoming?.state === "opened") {
		return {
			action: { href: SANTA_HREF, label: "See what you got" },
			line: openedLine(viewer),
			sealed: false,
		};
	}
	if (out && out.state !== "returned") {
		const matched = viewer.entry?.state === "matched";
		let line = matched
			? `You are matched. Gifts open on ${opens}.`
			: "Your gift is in. Waiting for a match.";
		if (out.state === "opened") {
			line = givenText(viewer);
		}
		return {
			action: { href: SANTA_HREF, label: "See your gift" },
			line,
			sealed: true,
		};
	}
	if (out?.returnedReason === "solo") {
		return {
			action: see,
			line: "Your gift came back: nobody was left to match with.",
			sealed: false,
		};
	}
	if (event.stage === "join") {
		return {
			action: { href: SANTA_HREF, label: "Join and put in a gift" },
			line: `${players(event.joinedCount)} joined. Put in a gift from your inventory and open one on ${opens}.`,
			sealed: false,
		};
	}
	return {
		action: see,
		line: `Joining is closed. ${fullNumber(event.joinedCount)} ${event.joinedCount === 1 ? "player" : "players"} joined in ${event.year}.`,
		sealed: false,
	};
}

/** The card for a signed-out visitor. */
function visitorCard(state: SantaState, zone: string): ViewerCard {
	const event = state.event as NonNullable<SantaState["event"]>;
	const opens = stampText(event.schedule.opensAt, zone);
	if (event.stage === "join") {
		return {
			action: "signin",
			line: `${players(event.joinedCount)} joined. Put in a gift from your inventory and open one on ${opens}.`,
			sealed: false,
		};
	}
	return {
		action: { href: SANTA_HREF, label: "See Secret Santa" },
		line:
			event.stage === "open"
				? "Gifts are being opened."
				: `Gifts open on ${opens}.`,
		sealed: true,
	};
}

/**
 * The card's text for the viewer, or null when there is nothing to show (no
 * event, or it is not running: not open yet, over or cancelled). Dates are on
 * the clock of `zone`.
 */
export function santaCardView(
	state: SantaState,
	zone = "UTC"
): SantaCardView | null {
	const { event, viewer } = state;
	if (!(event && ["join", "waiting", "open"].includes(event.stage))) {
		return null;
	}
	if (!viewer) {
		return { ...visitorCard(state, zone), shake: false, steps: [] };
	}
	return {
		...viewerCard(state, viewer, zone),
		shake: Boolean(viewer.incoming?.canOpen),
		steps: santaSteps(viewer, event.schedule.opensAt, zone),
	};
}

/** "Joining closes in 6 d 3 h", "Gifts open in 4 h 12 min", "Gifts are open". */
export function santaCardWhen(state: SantaState, now: number): string {
	const { event } = state;
	if (!event) {
		return "";
	}
	if (event.stage === "join") {
		return `Joining closes in ${countdownText(countdownTo(event.schedule.signupClosesAt, now))}`;
	}
	if (event.stage === "waiting") {
		return `Gifts open in ${countdownText(countdownTo(event.schedule.opensAt, now))}`;
	}
	return "Gifts are open";
}
