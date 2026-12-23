// What an item history entry says, in plain words. One table: an entry's
// key (`created:<origin>`, `<event>:<via>`, then `<event>`) names its icon,
// its tone and its sentence. A sentence is a list of parts so the page can
// show players and items as chips; `partsToText` is the same sentence as
// text (screen readers, tests).
import { plainText } from "@hype/contracts/colour-codes";
import type {
	HistoryEvent,
	HistoryItem,
	HistoryPlayer,
} from "@hype/contracts/item-history";
import {
	ArrowLeftRightIcon,
	BanknoteIcon,
	BookOpenIcon,
	CircleHelpIcon,
	CrosshairIcon,
	FlameIcon,
	GiftIcon,
	HammerIcon,
	LandmarkIcon,
	LockIcon,
	LockOpenIcon,
	type LucideIcon,
	MedalIcon,
	PackageOpenIcon,
	RotateCcwIcon,
	ShieldIcon,
	ShoppingBagIcon,
	TagIcon,
	Trash2Icon,
	TrophyIcon,
	Undo2Icon,
	WandIcon,
} from "lucide-react";

import { formatCredits } from "@/lib/format";

export type Part =
	| string
	| { player: HistoryPlayer }
	| { item: HistoryItem }
	| { credits: number };

/**
 * What kind of step it is, for the colour of its marker: `found` takes the
 * item's quality colour, `sale` and `win` the success tone, `trade` the
 * brand, `end` the destructive tone; the rest stay quiet.
 */
export type EventTone = "found" | "sale" | "trade" | "win" | "end" | "quiet";

/**
 * What the wording reads of an entry. A full history entry has all of it; a
 * "recent movements" row has the first five.
 */
export type EventFacts = Pick<
	HistoryEvent,
	"event" | "from" | "price" | "to" | "via"
> &
	Partial<
		Pick<HistoryEvent, "actor" | "origin" | "quantity" | "recorded" | "source">
	>;

export interface EventKind {
	icon: LucideIcon;
	/** The step in two or three words (the marker's label). */
	label: string;
	text: (event: EventFacts) => Part[];
	tone: EventTone;
}

type Piece = Part | Part[] | null | false | undefined;

/** A sentence from pieces: nested lists are flattened, empty pieces dropped. */
const say = (...pieces: Piece[]): Part[] =>
	pieces.flatMap((piece) => {
		if (piece === null || piece === false || piece === undefined) {
			return [];
		}
		return Array.isArray(piece) ? piece : [piece];
	});

const who = (player: HistoryPlayer | null | undefined): Part =>
	player ? { player } : "an unknown player";

const by = (player: HistoryPlayer | null | undefined): Piece =>
	player ? [" by ", { player }] : null;

const outOf = (event: EventFacts): Piece =>
	event.source ? [" from ", { item: event.source }] : null;

const price = (event: EventFacts): Piece =>
	event.price === null ? null : [" for ", { credits: event.price }];

/** Where a game or a giveaway handed the item over (`via` of a `won` or a hold). */
const HOLDERS: Record<string, string> = {
	challenge: "an event campaign",
	challengeset: "an event campaign",
	coinflip: "a coinflip",
	giveaway: "a giveaway",
	jackpot: "the jackpot",
	lottery: "the lottery",
	mysterybox: "a mystery box",
	playercontract: "a Workshop contract",
	safe: "Break the Safe",
};

const holder = (event: EventFacts): string =>
	HOLDERS[event.via ?? ""] ?? "a game";

const found = (
	icon: LucideIcon,
	label: string,
	text: EventKind["text"]
): EventKind => ({ icon, label, text, tone: "found" });

const quiet = (
	icon: LucideIcon,
	label: string,
	text: EventKind["text"]
): EventKind => ({ icon, label, text, tone: "quiet" });

const ended = (
	icon: LucideIcon,
	label: string,
	sentence: string
): EventKind => ({
	icon,
	label,
	text: (e) => say(sentence, by(e.from)),
	tone: "end",
});

export const EVENT_KINDS: Record<string, EventKind> = {
	banked: quiet(LandmarkIcon, "Banked", () => ["Moved to the bank"]),
	"created:chest": found(PackageOpenIcon, "Unboxed", (e) =>
		say("Unboxed", outOf(e), by(e.to))
	),
	"created:craft": found(HammerIcon, "Crafted", (e) =>
		say("Crafted", by(e.to))
	),
	"created:drop": found(CrosshairIcon, "Dropped", (e) =>
		say("Dropped in game for ", who(e.to))
	),
	"created:event": found(CrosshairIcon, "Event drop", (e) =>
		say("Dropped during an event for ", who(e.to))
	),
	"created:gift": found(GiftIcon, "Gift", (e) =>
		say("Bought in the shop", by(e.actor), " as a gift for ", who(e.to))
	),
	"created:import": quiet(RotateCcwIcon, "Carried over", (e) =>
		say("Carried over from the old site for ", who(e.to))
	),
	"created:refund": quiet(Undo2Icon, "Given back", (e) =>
		say("Given back to ", who(e.to), " after it was not delivered in game")
	),
	"created:reward": found(MedalIcon, "Reward", (e) =>
		say("Earned as a reward", by(e.to))
	),
	"created:shop": found(ShoppingBagIcon, "Bought", (e) =>
		say("Bought in the shop", by(e.to))
	),
	"created:staff": quiet(ShieldIcon, "Staff grant", (e) =>
		say(
			"Given to ",
			who(e.to),
			" by staff",
			e.actor ? [" (", who(e.actor), ")"] : null
		)
	),
	"created:unknown": quiet(CircleHelpIcon, "First seen", (e) =>
		say("First seen with ", who(e.to))
	),
	"created:unrecorded": quiet(CircleHelpIcon, "First seen", (e) =>
		say(
			"Owned by ",
			who(e.to),
			" since at least this date. Earlier history was not recorded."
		)
	),
	destroyed: ended(Trash2Icon, "Destroyed", "Destroyed"),
	"destroyed:deleted": ended(Trash2Icon, "Deleted", "Deleted"),
	"destroyed:refund": ended(
		Undo2Icon,
		"Refunded",
		"Removed when its purchase was refunded"
	),
	"destroyed:shop-sell": ended(
		BanknoteIcon,
		"Sold back",
		"Sold back to the shop"
	),
	"destroyed:worn-out": ended(
		HammerIcon,
		"Worn out",
		"Worn out in Mann vs. Machine"
	),
	listed: quiet(TagIcon, "Listed", (e) =>
		say("Listed on the market", price(e), by(e.from))
	),
	locked: quiet(LockIcon, "Held", (e) => say("Held by ", holder(e))),
	// #945: a title the site gave for a role or a result, taken back.
	revoked: {
		icon: ShieldIcon,
		label: "Taken back",
		text: (e) => say("Taken back from ", who(e.from), " by the site"),
		tone: "end",
	},
	sold: {
		icon: BanknoteIcon,
		label: "Sold",
		text: (e) => say("Sold to ", who(e.to), by(e.from), price(e)),
		tone: "sale",
	},
	"sold:mysterybox": {
		icon: GiftIcon,
		label: "Sold",
		text: (e) => say("Sold to ", who(e.to), by(e.from), " in a mystery box"),
		tone: "sale",
	},
	traded: {
		icon: ArrowLeftRightIcon,
		label: "Traded",
		text: (e) => say("Traded from ", who(e.from), " to ", who(e.to)),
		tone: "trade",
	},
	// #1351: a trade offer sent as a gift.
	"traded:trade-gift": {
		icon: GiftIcon,
		label: "Gifted",
		text: (e) =>
			say("Gifted by ", who(e.from), " to ", who(e.to), " in a trade"),
		tone: "trade",
	},
	unbanked: quiet(LandmarkIcon, "Taken out", () => ["Taken out of the bank"]),
	// The server moved every banked copy back when the bank was retired.
	"unbanked:bank-retired": quiet(LandmarkIcon, "Moved back", () => [
		"Moved back to the inventory when the bank was retired",
	]),
	unlisted: quiet(TagIcon, "Unlisted", () => ["Taken off the market"]),
	unlocked: quiet(LockOpenIcon, "Released", (e) =>
		say("Released by ", holder(e), " to its owner")
	),
	// #1351: a Gift Wrap made the copy a present; its owner opened it.
	unwrapped: {
		icon: GiftIcon,
		label: "Unwrapped",
		text: (e) =>
			e.from
				? say("Unwrapped by ", who(e.to), ", a present from ", who(e.from))
				: say("Unwrapped", by(e.to)),
		tone: "trade",
	},
	used: ended(WandIcon, "Used", "Used"),
	"used:applied": ended(WandIcon, "Used", "Used"),
	"used:collection": ended(
		BookOpenIcon,
		"Collected",
		"Placed in the collection book"
	),
	"used:craft": ended(FlameIcon, "Crafted away", "Used up in a craft"),
	"used:in-game": ended(WandIcon, "Used", "Used in game"),
	"used:opened": ended(PackageOpenIcon, "Opened", "Opened"),
	"used:tickets": ended(WandIcon, "Spent", "Spent as voting tickets"),
	won: {
		icon: TrophyIcon,
		label: "Won",
		text: (e) =>
			say("Won by ", who(e.to), " from ", who(e.from), " in ", holder(e)),
		tone: "win",
	},
	wrapped: quiet(GiftIcon, "Wrapped", (e) =>
		say("Wrapped as a present", by(e.actor))
	),
};

const FALLBACK: EventKind = quiet(CircleHelpIcon, "Recorded", (e) => [
	`Recorded: ${e.event}`,
]);

/** The table row of an entry: the most specific key that exists. */
export function eventKind(event: EventFacts): EventKind {
	const detail =
		event.event === "created"
			? (event.recorded !== false && event.origin) || "unrecorded"
			: (event.via ?? "");
	return (
		EVENT_KINDS[`${event.event}:${detail}`] ??
		EVENT_KINDS[event.event === "created" ? "created:unknown" : event.event] ??
		FALLBACK
	);
}

/** The sentence of an entry; an old stack that moves as one row says so. */
export function eventParts(event: EventFacts): Part[] {
	const parts = eventKind(event).text(event);
	const quantity = event.quantity ?? 1;
	return quantity > 1 ? [...parts, ` (a stack of ${quantity})`] : parts;
}

/** A sentence as plain text. */
export const partsToText = (parts: readonly Part[]): string =>
	parts
		.map((part) => {
			if (typeof part === "string") {
				return part;
			}
			if ("player" in part) {
				return part.player.name;
			}
			if ("item" in part) {
				return plainText(part.item.name);
			}
			return formatCredits(part.credits, { unit: true });
		})
		.join("");
