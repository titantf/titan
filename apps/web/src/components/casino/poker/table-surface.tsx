"use client";

import type { PokerView } from "@hype/contracts/poker";
import { Card, CardContent } from "@hype/ui/components/card";
import type { ReactNode } from "react";

import { CardDealer } from "@/components/beui/card-dealer";
import { pokerCards } from "../tables/card-zones";
import { PokerBoard } from "./poker-board";
import { Chair } from "./poker-seat";
import { type ShownTable, slotOf, winningCards } from "./table-state";

import "./poker.css";

/** The felt and the six chairs, at a real table and at the practice table. */
export function TableSurface({
	cards,
	clockOffset,
	head,
	onPick,
	picked,
	shown,
	status,
	view,
}: {
	/** The viewer's two cards, or empty. */
	cards: readonly string[];
	clockOffset: number;
	/** What stands above the table. */
	head: ReactNode;
	/** Null when the viewer cannot sit down. */
	onPick: ((place: number) => void) | null;
	/** The chair the viewer wants, or null. */
	picked: number | null;
	shown: ShownTable;
	/** The line on the table where no clock runs. */
	status?: string;
	view: PokerView;
}) {
	const { board, chairs, ended } = shown;
	const { mine } = view;
	const win = ended ? winningCards(ended) : null;
	const places = chairs
		.map((seat, place) => ({ place, seat }))
		.sort((a, b) => slotOf(a.place, mine) - slotOf(b.place, mine));
	return (
		<Card>
			<CardContent className="space-y-4">
				{head}
				<CardDealer
					cards={pokerCards(shown, mine, cards)}
					className="poker-room"
				>
					<div className="poker-table">
						<PokerBoard
							clockOffset={clockOffset}
							shown={shown}
							status={status}
							view={view}
							win={win}
						/>
						<ul aria-label="Chairs" className="poker-chairs">
							{places.map(({ place, seat }) => (
								<Chair
									board={board}
									button={shown.button === place}
									clockOffset={clockOffset}
									key={place}
									onPick={onPick}
									over={ended !== null}
									ownCards={cards}
									picked={picked === place}
									place={place}
									seat={seat}
									view={view}
									win={win}
								/>
							))}
						</ul>
					</div>
				</CardDealer>
			</CardContent>
		</Card>
	);
}
