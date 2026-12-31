import type { BlackjackHand, BlackjackSeat } from "@hype/contracts/blackjack";
import { handLabel } from "@hype/contracts/blackjack-rules";
import { cn } from "@hype/ui/lib/utils";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { CardZone } from "../tables/card-table";
import { handZone } from "../tables/card-zones";
import { UserChip } from "../user-chip";
import { resultWords } from "./words";

/** Degrees between two cards of the viewer's hand, held like a fan. */
const OWN_FAN = 4;

function Hand({
	hand,
	label,
	own,
	playing,
	split,
	zone,
}: {
	hand: BlackjackHand;
	label: string;
	own: boolean;
	/** The hand whose turn it is. */
	playing: boolean;
	split: boolean;
	/** Where the card dealer puts the cards of this hand. */
	zone: string;
}) {
	const words = handLabel(hand.cards, split);
	const result = resultWords(hand.result);
	return (
		<div
			aria-current={playing ? "true" : undefined}
			className={cn(
				"min-w-0 rounded-xl p-2 transition-colors",
				own && "text-center",
				playing && "bg-tint-strong"
			)}
		>
			<CardZone
				className={own ? "justify-center" : undefined}
				fan={own ? OWN_FAN : 0}
				label={`${label}, ${words}`}
				lifts={own}
				small={!own}
				zone={zone}
			/>
			<p
				className={cn(
					"mt-2 flex flex-wrap items-center gap-x-2 text-sm",
					own && "justify-center"
				)}
			>
				<span className="font-semibold tabular-nums">{words}</span>
				<CurrencyAmount
					amount={hand.coins}
					className="text-muted-foreground"
					currency="luckycoins"
				/>
				{hand.doubled ? (
					<span className="text-muted-foreground">doubled</span>
				) : null}
				{result ? (
					<span
						className={cn(
							"titan-late font-medium",
							hand.result === "win" && "text-success"
						)}
					>
						{result}
					</span>
				) : null}
			</p>
		</div>
	);
}

/** What became of the insurance of a seat. */
function Insurance({ over, seat }: { over: boolean; seat: BlackjackSeat }) {
	if (!seat.insurance) {
		return null;
	}
	const paid = seat.insurancePayout > 0;
	return (
		<p className="text-muted-foreground text-xs">
			Insurance <CurrencyAmount amount={seat.insurance} currency="luckycoins" />
			{over ? (
				<span className="titan-late">{paid ? ", paid" : ", lost"}</span>
			) : null}
		</p>
	);
}

/** One player at the table: their hands, their coins and how each one ended. */
export function Seat({
	over,
	own,
	seat,
	turn,
}: {
	over: boolean;
	own: boolean;
	seat: BlackjackSeat;
	/** Which hand is played now, or null. */
	turn: number | null;
}) {
	const { hands, user } = seat;
	const split = hands.length > 1;
	const whose = own ? "Your hand" : `Hand of ${user?.name || "a player"}`;
	const numbered = hands.map((hand, at) => ({ at, hand }));
	return (
		<div className={cn("space-y-1", own && "text-center")}>
			{own ? (
				<h2 className="font-medium">{split ? "Your hands" : "Your hand"}</h2>
			) : (
				<UserChip marks={false} user={user} />
			)}
			{hands.length === 0 ? (
				<p className="py-2 text-muted-foreground text-sm">
					Bet <CurrencyAmount amount={seat.coins} currency="luckycoins" />
				</p>
			) : (
				<div
					className={cn(
						"-mx-2 flex flex-wrap gap-1",
						own && "justify-center gap-3"
					)}
				>
					{numbered.map(({ at, hand }) => (
						<Hand
							hand={hand}
							key={at}
							label={split ? `${whose}, ${at + 1} of 2` : whose}
							own={own}
							playing={turn === at}
							split={split}
							zone={handZone(seat.position, at)}
						/>
					))}
				</div>
			)}
			<Insurance over={over} seat={seat} />
		</div>
	);
}
