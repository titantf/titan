import type { BlackjackVerification } from "@hype/contracts/blackjack";
import { handLabel } from "@hype/contracts/blackjack-rules";

import { CardRow } from "../tables/titan-card";
import { dealtLetters, handsBySeat } from "./table-state";

function DealtHand({
	cards,
	name,
	split = false,
}: {
	cards: readonly string[];
	name: string;
	split?: boolean;
}) {
	return (
		<li className="space-y-1.5">
			<p className="text-sm">
				<span className="text-muted-foreground">{name}</span>{" "}
				<span className="font-medium">{handLabel(cards, split)}</span>
			</p>
			<CardRow cards={cards} label={`Cards of ${name}`} small />
		</li>
	);
}

/** Every card of a round that is over, for the fairness page (#848). */
export function DealtCards({
	dealer,
	hands,
}: Pick<BlackjackVerification, "dealer" | "hands">) {
	return (
		<section aria-label="Cards that were dealt" className="space-y-3">
			<h2 className="font-semibold text-base">Cards that were dealt</h2>
			<ul className="flex flex-wrap gap-x-6 gap-y-4">
				<DealtHand cards={dealer} name="Dealer" />
				{handsBySeat(hands).map(({ cards, name, split }) => (
					<DealtHand cards={cards} key={name} name={name} split={split} />
				))}
			</ul>
			<p className="text-muted-foreground text-sm">
				These are the first cards of the deck: one to each seat, the open card
				of the dealer, a second one to each seat, the hidden card of the dealer,
				then every card that was drawn.
			</p>
		</section>
	);
}

/** The whole deck as it was hashed, to copy; the dealt cards stand out. */
export function DeckText({
	dealer,
	deck,
	hands,
}: Pick<BlackjackVerification, "dealer" | "deck" | "hands">) {
	const dealt = dealtLetters(dealer, hands);
	return (
		<>
			<strong>{deck.slice(0, dealt)}</strong>
			<span className="text-muted-foreground">{deck.slice(dealt)}</span>
		</>
	);
}
