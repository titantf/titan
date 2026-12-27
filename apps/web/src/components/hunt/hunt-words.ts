// The words and the clock of The Hunt (#387), without any React.
import type {
	HuntCardPlace,
	HuntCardView,
	HuntClueKind,
	HuntMine,
	HuntNow,
	HuntView,
} from "@hype/contracts/hunt";
import { HUNT_KEEP_MINUTES } from "@hype/contracts/hunt-limits";

import { ordinal } from "@/components/casino/format";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2d 3h", "1h 20m" or "5:09" until `at`; null without a time or once it is past. */
export function countdown(at: string | null, now: number): string | null {
	const left = at ? Date.parse(at) - now : Number.NaN;
	if (!(left > 0)) {
		return null;
	}
	if (left >= DAY) {
		return `${Math.floor(left / DAY)}d ${Math.floor((left % DAY) / HOUR)}h`;
	}
	if (left >= HOUR) {
		return `${Math.floor(left / HOUR)}h ${Math.floor((left % HOUR) / MINUTE)}m`;
	}
	const seconds = Math.ceil(left / SECOND);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export type CardState = "found" | "hidden" | "out";

/** Found by somebody, out on a server right now, or still to come. */
export function cardState(card: HuntCardView, now: HuntNow): CardState {
	if (card.foundAt) {
		return "found";
	}
	return now.phase === "hidden" && now.card === card.card ? "out" : "hidden";
}

/** The name of card `number` of the hunt. */
export const cardName = (hunt: HuntView, number: number | null): string =>
	hunt.cards.find((card) => card.card === number)?.name ?? "next card";

/** The heading over what goes on now. */
export function nowTitle(hunt: HuntView): string {
	const { card, phase } = hunt.now;
	if (phase === "hidden") {
		return `The ${cardName(hunt, card)} is out now`;
	}
	if (phase === "waiting") {
		return hunt.found === 0
			? "The first card is coming"
			: "The next card is coming";
	}
	return phase === "race" ? "All nine are found" : "The hunt is over";
}

/** The clues in the order they come. */
const CLUE_ORDER: readonly HuntClueKind[] = ["mode", "map", "area"];

export interface ClueStep {
	kind: HuntClueKind;
	state: "known" | "later" | "next";
	/** The clue; null while it is still to come. */
	text: string | null;
}

/**
 * The clues to the card that is out as steps: the known ones, then what is
 * still to come. Without a time for the next one there is nothing to come, and
 * a kind that was not told is left out.
 */
export function clueSteps({
	clues,
	nextClueAt,
}: Pick<HuntNow, "clues" | "nextClueAt">): ClueStep[] {
	const known = new Map(clues.map(({ kind, text }) => [kind, text]));
	const next = CLUE_ORDER.find((kind) => !known.has(kind));
	return CLUE_ORDER.flatMap((kind): ClueStep[] => {
		const text = known.get(kind);
		if (text !== undefined) {
			return [{ kind, state: "known", text }];
		}
		return nextClueAt
			? [{ kind, state: kind === next ? "next" : "later", text: null }]
			: [];
	});
}

/** Where a card is while its holder does not have it in the inventory. */
export const PLACE_WORDS: Record<
	Exclude<HuntCardPlace, "inventory">,
	string
> = {
	auction: "At auction",
	bundle: "For sale in a bundle",
	collection: "In their collection",
	elsewhere: "In a game or on its way",
	listing: "For sale",
	wrapped: "Wrapped as a present",
};

/** "You are 2nd of 4". */
export const standingLine = (place: number, players: number): string =>
	place === 1 ? "You are ahead" : `You are ${ordinal(place)} of ${players}`;

/** Why nobody is in the standings. */
export const emptyStandings = (found: number): string =>
	found === 0
		? "Nobody has a card yet. The first one found leads."
		: "No card is in an inventory right now, so nobody is ahead.";

/** "You have 3 of 9 cards". */
export const heldLine = (held: number, total: number): string =>
	held === total
		? `You have all ${total} cards`
		: `You have ${held} of ${total} cards`;

/** The rules; `returnDays` is null while no card goes back into play. */
export const huntRules = (returnDays: number | null): string[] => [
	"One card at a time is hidden on one of our game servers. There is only one of each.",
	"Clues show up here one after the other: the game mode, the map, then the area.",
	"Walk into the card to pick it up. You can trade, sell or give it away.",
	"The first player who has all nine cards at once claims the win. If the time is up first, the player with the most cards wins.",
	...(returnDays === null
		? []
		: [
				`Keep playing. While the hunt runs, a card whose holder does not play for ${HUNT_KEEP_MINUTES} minutes in ${returnDays} days goes back into play.`,
			]),
];

/** The cards that leave this player at the same moment, the next ones first. */
export function leavesTogether(
	hunt: HuntView,
	leaves: HuntMine["leaves"]
): { at: string; cards: string }[] {
	const groups = new Map<string, string[]>();
	for (const { at, card } of leaves.toSorted((a, b) =>
		a.at.localeCompare(b.at)
	)) {
		groups.set(at, [...(groups.get(at) ?? []), cardName(hunt, card)]);
	}
	return [...groups].map(([at, names]) => ({ at, cards: names.join(", ") }));
}

/** How a hunt ended: the heading and the line under it. */
export function endWords(
	hunt: Pick<HuntView, "cards" | "winner" | "winnerCards">,
	mine: boolean
): { text: string; title: string } {
	const { cards, winner, winnerCards } = hunt;
	// Cards without a player: the winner deleted their account.
	if (!(winner || mine) && winnerCards === null) {
		return {
			text: "The time was up and nobody had a card. The prize waits for a later hunt.",
			title: "Nobody won",
		};
	}
	const title = mine ? "You won the hunt" : `${winner?.name || "A player"} won`;
	if (winnerCards !== null && winnerCards < cards.length) {
		const most = `the most cards when the time was up: ${winnerCards} of ${cards.length}`;
		return {
			text: mine
				? `You had ${most}. The prize is in your inventory, and the cards stay yours.`
				: `This player had ${most}. Everyone keeps the cards they have.`,
			title,
		};
	}
	return {
		text: mine
			? "You were the first with all nine cards. The prize is in your inventory, and the cards stay yours."
			: "The first player with all nine cards. Everyone keeps the cards they have.",
		title,
	};
}
