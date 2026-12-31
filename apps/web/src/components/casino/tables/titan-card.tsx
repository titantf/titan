import {
	type BlackjackSuit,
	cardName,
	cardRank,
	cardSuit,
} from "@hype/contracts/blackjack-rules";
import { cn } from "@hype/ui/lib/utils";

import "./titan-card.css";

const SUITS: Record<BlackjackSuit, string> = {
	clubs:
		"M12 2a4.6 4.6 0 0 1 4.1 6.7 4.6 4.6 0 1 1-3.1 8.2L14.5 22h-5l1.5-5.1a4.6 4.6 0 1 1-3.1-8.2A4.6 4.6 0 0 1 12 2Z",
	diamonds: "M12 2 20 12 12 22 4 12Z",
	hearts:
		"M12 21C7 17 2.5 13 2.5 8.5A5 5 0 0 1 12 6a5 5 0 0 1 9.5 2.5C21.5 13 17 17 12 21Z",
	spades:
		"M12 2C8 7 3 10 3 14.5a4.5 4.5 0 0 0 8 2.8L9.5 22h5L13 17.3a4.5 4.5 0 0 0 8-2.8C21 10 16 7 12 2Z",
};

function Suit({
	className,
	suit,
}: {
	className?: string;
	suit: BlackjackSuit;
}) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			viewBox="0 0 24 24"
		>
			<path d={SUITS[suit]} />
		</svg>
	);
}

/** The open side of a card, as big as the box around it. */
export function CardFace({ card }: { card: string }) {
	const suit = cardSuit(card);
	return (
		<span aria-hidden="true" className="titan-face" data-suit={suit}>
			<span className="titan-corner">
				{cardRank(card)}
				<Suit suit={suit} />
			</span>
			<Suit className="titan-pip" suit={suit} />
		</span>
	);
}

/** The closed side. All cards have the same one. */
export function CardBack() {
	return <span aria-hidden="true" className="titan-back" />;
}

/** The size of a card, for a box that a face or a back fills. */
export const cardBox = (small: boolean): string =>
	small ? "titan-card titan-card-small" : "titan-card";

/** One open card that lies still, named for screen readers. */
export function TitanCard({
	card,
	small = false,
}: {
	card: string;
	small?: boolean;
}) {
	return (
		<span className={cardBox(small)}>
			<CardFace card={card} />
			<span className="sr-only">{cardName(card)}</span>
		</span>
	);
}

export interface RowLook {
	/** Beside each other, not on top of each other. */
	apart?: boolean;
	small?: boolean;
}

/**
 * How much of a row card `at` of `count` takes. On top of each other the rank
 * of each one stays in sight: each card but the last takes only the part that
 * shows, and less of it when a long hand has no room.
 */
export function rowPlace(
	at: number,
	count: number,
	{ apart = false, small = false }: RowLook
): string {
	if (apart || at === count - 1) {
		return "shrink-0";
	}
	return small ? "w-5.5 min-w-0" : "w-7 min-w-0";
}

/** Open cards that lie still, in a list of hands that are over. */
export function CardRow({
	apart = false,
	cards,
	className,
	label,
	small = false,
}: RowLook & {
	cards: readonly string[];
	className?: string;
	label: string;
}) {
	const placed = cards.map((card, at) => ({ at, card, id: `${at}-${card}` }));
	return (
		<ul aria-label={label} className={cn("flex", apart && "gap-1", className)}>
			{placed.map(({ at, card, id }) => (
				<li className={rowPlace(at, cards.length, { apart, small })} key={id}>
					<TitanCard card={card} small={small} />
				</li>
			))}
		</ul>
	);
}
