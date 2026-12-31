import type { PokerOpenCard } from "@hype/contracts/poker";

import { TitanCard } from "../tables/titan-card";

function OpenCards({
	cards,
	title,
}: {
	cards: readonly PokerOpenCard[];
	title: string;
}) {
	return (
		<section aria-label={title} className="space-y-2">
			<h3 className="font-medium text-sm">{title}</h3>
			<ul className="grid gap-3 sm:grid-cols-2">
				{cards.map(({ card, position, salt }) => (
					<li className="flex items-center gap-3" key={position}>
						<TitanCard card={card} small />
						<dl className="min-w-0 text-xs">
							<dt className="text-muted-foreground">Place in the deck</dt>
							<dd>{position}</dd>
							<dt className="text-muted-foreground">Salt</dt>
							<dd className="break-all">{salt}</dd>
						</dl>
					</li>
				))}
			</ul>
		</section>
	);
}

/** Every card of a hand that lay open, with what opens its hash (#848). */
export function ShownCards({
	board,
	own,
	shown,
}: {
	board: readonly PokerOpenCard[];
	/** The two cards of the viewer; empty for everybody else. */
	own: readonly PokerOpenCard[];
	/** The hands that were shown, in the order they were dealt. */
	shown: readonly (readonly PokerOpenCard[])[];
}) {
	return (
		<section aria-label="Cards that lay open" className="space-y-4">
			<h2 className="font-semibold text-base">Cards that lay open</h2>
			<p className="text-muted-foreground text-sm">
				Folded cards and cards that were never dealt stay closed for good, so
				nobody learns what another player threw away.
				{own.length > 0 ? " Your own cards are shown only to you." : null}
			</p>
			{own.length > 0 ? <OpenCards cards={own} title="Your cards" /> : null}
			{board.length > 0 ? (
				<OpenCards cards={board} title="Cards on the table" />
			) : null}
			{shown.map((cards, at) => (
				<OpenCards
					cards={cards}
					key={cards[0]?.position}
					title={`Shown hand ${at + 1}`}
				/>
			))}
		</section>
	);
}

/** The hash of each of the 52 cards, in the order of the deck. */
export function DeckHashes({ deck }: { deck: readonly string[] }) {
	return (
		<details>
			<summary className="cursor-pointer font-medium text-sm">
				The hashes of all {deck.length} cards
			</summary>
			<ol className="mt-2 list-decimal space-y-1 pl-8 text-muted-foreground text-xs">
				{deck.map((hash) => (
					<li className="break-all" key={hash}>
						{hash}
					</li>
				))}
			</ol>
		</details>
	);
}
