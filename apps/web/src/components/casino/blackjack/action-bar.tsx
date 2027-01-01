"use client";

import type {
	BlackjackMove,
	BlackjackSeat,
	BlackjackView,
} from "@hype/contracts/blackjack";
import {
	type BlackjackPlay,
	blackjackPlays,
	playCost,
} from "@hype/contracts/blackjack-rules";
import { Button } from "@hype/ui/components/button";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { playSfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";
import { unansweredBet } from "../tables/repeat-bet";
import { HELD_WORDS, SlipRow, TableBar } from "../tables/slip-bar";
import { TitanChip } from "../tables/titan-chip";
import { TurnPart } from "../tables/turn-part";
import { useTimeUp } from "../tables/use-round-clock";
import {
	askedOf,
	BLACKJACK_CHIPS,
	betError,
	insuranceOffer,
	isTableFull,
	lastBet,
} from "./table-state";
import { useMakeMove, usePlaceBet } from "./use-blackjack";
import { waitWords } from "./words";

const LIMIT_TOAST = "blackjack-limit";
const none = () => undefined;

const PLAY_NAMES: Record<BlackjackPlay, string> = {
	double: "Double",
	hit: "Hit",
	split: "Split",
	stand: "Stand",
};

const seatAt = (
	seats: readonly BlackjackSeat[] | undefined,
	position: number | null
): BlackjackSeat | null =>
	position === null ? null : (seats?.[position] ?? null);

/* --------------------------------- betting -------------------------------- */

/** What the row under the chips says. */
function BetText({
	full,
	held,
	placed,
	waiting,
}: {
	full: boolean;
	held: boolean;
	placed: number;
	waiting: number;
}) {
	if (full) {
		return "Every seat is taken. You can bet on the next round.";
	}
	if (held) {
		return HELD_WORDS;
	}
	if (waiting > 0) {
		return (
			<>
				<CurrencyAmount amount={waiting} currency="luckycoins" /> to bet
			</>
		);
	}
	if (placed > 0) {
		return (
			<>
				Your bet is <CurrencyAmount amount={placed} currency="luckycoins" />
			</>
		);
	}
	return "Tap the chips to make your bet.";
}

/** The chips and the slip. Nothing is paid until "Place bet". */
function BetBar({
	balance,
	onTaps,
	signedIn,
	taps,
	timeUp,
	view,
}: {
	/** Null while it is not known, and for a visitor. */
	balance: number | null;
	onTaps: (taps: readonly number[]) => void;
	signedIn: boolean;
	/** What each tap added, so Undo takes back one tap. */
	taps: readonly number[];
	timeUp: boolean;
	view: BlackjackView;
}) {
	const { round, table } = view;
	const place = usePlaceBet(() => {
		onTaps([]);
		playSfx("coin");
	});
	const waiting = taps.reduce((sum, coins) => sum + coins, 0);
	const placed = seatAt(round.seats, view.mine)?.coins ?? 0;
	const full = isTableFull(view);
	const locked = timeUp || full || place.isPending;
	const unanswered = unansweredBet(place, round.number);
	const held = unanswered !== null;
	const earlier = lastBet(seatAt(view.last?.seats, view.mineLast));
	const add = (coins: number) => {
		const error = betError({
			add: coins,
			balance,
			placed,
			slip: waiting,
			table,
		});
		if (error) {
			toast.error(error, { id: LIMIT_TOAST });
			return;
		}
		playSfx("tick");
		onTaps([...taps, coins]);
	};
	return (
		<TableBar>
			<div className="flex gap-1">
				{BLACKJACK_CHIPS[table].map((coins) => (
					<Button
						aria-label={`Add ${coins} lucky coins`}
						className="h-12 min-w-0 flex-1 px-0"
						disabled={locked || held}
						key={coins}
						onClick={() => add(coins)}
						variant="ghost"
					>
						<TitanChip coins={coins} large />
					</Button>
				))}
			</div>
			<SlipRow
				busy={place.isPending}
				filled={waiting > 0}
				held={held}
				locked={locked}
				onClear={() => {
					place.reset();
					onTaps([]);
				}}
				onPlace={() =>
					place.mutate(
						unanswered ?? { coins: waiting, round: round.number, table }
					)
				}
				onRepeat={
					earlier !== null && placed === 0 && !full ? () => add(earlier) : null
				}
				onUndo={() => onTaps(taps.slice(0, -1))}
				placeLabel={placed > 0 ? "Add to bet" : "Place bet"}
				signedIn={signedIn}
			>
				<BetText full={full} held={held} placed={placed} waiting={waiting} />
			</SlipRow>
		</TableBar>
	);
}

/* ---------------------------------- moves --------------------------------- */

interface TurnProps {
	/** The move that is being sent, or null. */
	busy: BlackjackMove | null;
	locked: boolean;
	/** Sends a move; `cost` is checked against the balance first. */
	onMove: (move: BlackjackMove, cost: number) => void;
	seat: BlackjackSeat;
}

const MOVE_BUTTON = "h-12 min-w-0 flex-1 flex-col gap-0 px-1";

function MoveButtons({
	at,
	busy,
	locked,
	onMove,
	seat,
}: TurnProps & {
	/** The hand that is played. */
	at: number;
}) {
	const hand = seat.hands[at];
	if (!hand) {
		return null;
	}
	return (
		<TurnPart label="Your turn">
			<div className="flex gap-2">
				{blackjackPlays(seat.hands, at).map((play) => {
					const cost = playCost(play, hand);
					return (
						<Button
							busy={busy === play}
							className={MOVE_BUTTON}
							disabled={locked}
							key={play}
							onClick={() => onMove(play, cost)}
							size="lg"
							variant={play === "hit" ? "default" : "secondary"}
						>
							<span>{PLAY_NAMES[play]}</span>
							{cost > 0 ? (
								<CurrencyAmount
									amount={cost}
									className="font-normal text-xs"
									currency="luckycoins"
								/>
							) : null}
						</Button>
					);
				})}
			</div>
		</TurnPart>
	);
}

function InsuranceButtons({ busy, locked, onMove, seat }: TurnProps) {
	const cost = insuranceOffer(seat);
	return (
		<TurnPart label="Insurance">
			<p className="px-1.5 text-muted-foreground text-sm">
				Insurance pays 2 to 1 if the dealer has a blackjack, and is lost if not.
			</p>
			<div className="flex gap-2">
				<Button
					busy={busy === "insurance"}
					className="h-12 flex-1"
					disabled={locked}
					onClick={() => onMove("insurance", cost)}
					size="lg"
					variant="secondary"
				>
					Insure for <CurrencyAmount amount={cost} currency="luckycoins" />
				</Button>
				<Button
					busy={busy === "no-insurance"}
					className="h-12 flex-1"
					disabled={locked}
					onClick={() => onMove("no-insurance", 0)}
					size="lg"
				>
					No thanks
				</Button>
			</div>
		</TurnPart>
	);
}

/** What the player can do now: bet, answer, play, or wait for the others. */
export function ActionBar({
	clockOffset,
	view,
}: {
	clockOffset: number;
	view: BlackjackView;
}) {
	const { round, table } = view;
	const me = useMe();
	const signedIn = Boolean(me.data);
	const balance = me.data?.balances.luckycoins ?? null;
	const [taps, setTaps] = useState<readonly number[]>([]);
	const move = useMakeMove(none);
	const timeUp = useTimeUp(round.endsAt, clockOffset);
	const asked = askedOf(view);
	const seat = seatAt(round.seats, view.mine);

	if (asked === "bet") {
		return (
			<BetBar
				balance={balance}
				onTaps={setTaps}
				signedIn={signedIn}
				taps={taps}
				timeUp={timeUp}
				view={view}
			/>
		);
	}
	if (asked === "wait" || !seat) {
		return (
			<TableBar>
				<SlipRow
					busy={false}
					filled={false}
					locked
					onClear={none}
					onPlace={none}
					onRepeat={null}
					onUndo={none}
					placeLabel=""
					signedIn={signedIn}
				>
					{waitWords(view)}
				</SlipRow>
			</TableBar>
		);
	}
	const turn: TurnProps = {
		busy: move.isPending ? (move.variables?.move ?? null) : null,
		locked: timeUp || move.isPending,
		onMove: (next, cost) => {
			if (balance !== null && cost > balance) {
				toast.error("You do not have enough lucky coins for that.", {
					id: LIMIT_TOAST,
				});
				return;
			}
			move.mutate({ move: next, round: round.number, step: round.step, table });
		},
		seat,
	};
	return (
		<TableBar>
			{asked === "insurance" ? (
				<InsuranceButtons {...turn} />
			) : (
				<MoveButtons {...turn} at={round.turn?.hand ?? 0} />
			)}
		</TableBar>
	);
}
