import type { PokerSeat, PokerView } from "@hype/contracts/poker";
import { POKER_TURN_MS } from "@hype/contracts/poker-rules";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArmchairIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { CardZone, ClosedCards } from "../tables/card-table";
import { chairZone } from "../tables/card-zones";
import { useSecondsLeft } from "../tables/use-round-clock";
import { UserChip } from "../user-chip";
import { Coins } from "./coins";
import { type WinningCards, winMark } from "./poker-board";
import { blindOf, isLive, slotOf } from "./table-state";
import { nameOf, seatWords, worthOf } from "./words";

/** From here on the clock of a turn is red. */
const LOW_SECONDS = 5;
const TURN_SECONDS = POKER_TURN_MS / 1000;
/** Degrees between the two cards of a player, held like a fan. */
const PAIR_FAN = 8;

export const chairId = (place: number) => `poker-chair-${place}`;

function DealerButton() {
	return (
		<span className="poker-button" title="Dealer button">
			<span aria-hidden="true">D</span>
			<span className="sr-only">Dealer button</span>
		</span>
	);
}

/** A bot of the practice table, or a guest there: no profile to open. */
function BotChip({ user }: { user: NonNullable<PokerSeat["user"]> }) {
	return (
		<span className="inline-flex min-w-0 max-w-full items-center gap-2">
			<PlayerPicture
				className="size-5"
				player={{ avatar: user.avatar, flair: null, name: user.name }}
			/>
			<span className="truncate font-medium">{user.name}</span>
		</span>
	);
}

/** The time left for a move, as a bar that gets shorter. */
function TurnClock({
	clockOffset,
	endsAt,
}: {
	clockOffset: number;
	endsAt: string | null;
}) {
	const left = useSecondsLeft(endsAt, clockOffset) ?? 0;
	const part = Math.min(1, left / TURN_SECONDS);
	return (
		<span
			aria-hidden="true"
			className="block h-1.5 overflow-hidden rounded-full bg-tint-strong"
		>
			<span
				className="poker-clock block"
				data-low={left <= LOW_SECONDS ? "" : undefined}
				style={{ "--left": part } as CSSProperties}
				suppressHydrationWarning
			/>
		</span>
	);
}

interface ChairProps {
	board: readonly string[];
	button: boolean;
	clockOffset: number;
	/** The hand on the table is over. */
	over: boolean;
	/** The viewer's two cards, or empty. */
	ownCards: readonly string[];
	place: number;
	view: PokerView;
	win: WinningCards;
}

interface TakenProps extends ChairProps {
	seat: PokerSeat;
}

/** The open cards of a player: the viewer's own, or those that were shown. */
const openCards = ({ ownCards, place, seat, view }: TakenProps) =>
	place === view.mine ? ownCards : (seat.hand?.cards ?? []);

/** A folded hand is gone from the table, but its owner still sees it. */
function SeatCards(chair: TakenProps) {
	const { board, over, place, seat, view, win } = chair;
	const cards = openCards(chair);
	const live = isLive(seat);
	if (cards.length === 0) {
		return live ? (
			<ClosedCards fan={PAIR_FAN} name={nameOf(seat)} zone={chairZone(place)} />
		) : null;
	}
	const own = place === view.mine;
	const whose = own ? "Your cards" : `Cards of ${nameOf(seat)}`;
	const worth = worthOf(cards, board);
	return (
		<CardZone
			className={cn("shrink-0", !live && "opacity-50")}
			fan={PAIR_FAN}
			label={worth ? `${whose}, ${worth}` : whose}
			lifts={own}
			markOf={winMark(over && live ? win : null)}
			small
			zone={chairZone(place)}
		/>
	);
}

/** What the hand that is over gave a player who did not fold. */
function EndLines(chair: TakenProps) {
	const { board, seat } = chair;
	const payout = seat.hand?.payout ?? 0;
	const worth = worthOf(openCards(chair), board);
	return (
		<div className="titan-late">
			{payout > 0 ? (
				<p className="font-medium text-success">
					Won <Coins amount={payout} />
				</p>
			) : null}
			{worth ? <p className="text-muted-foreground">{worth}</p> : null}
			{seat.stack === 0 ? (
				<p className="text-muted-foreground">Out of coins</p>
			) : null}
		</div>
	);
}

/** What a player put in, and why a player has nothing to do. */
function PlayLines(chair: TakenProps) {
	const { board, over, seat, view } = chair;
	const bet = over ? 0 : (seat.hand?.bet ?? 0);
	const state =
		over && seat.hand ? "Folded" : seatWords(seat, view.round.playing);
	const worth = isLive(seat) ? worthOf(openCards(chair), board) : "";
	return (
		<>
			{bet > 0 ? (
				<p>
					{blindOf(view.round, seat, view.table) ?? "Bet"}{" "}
					<Coins amount={bet} className="font-semibold" />
				</p>
			) : null}
			{state ? <p className="text-muted-foreground">{state}</p> : null}
			{worth ? <p className="text-muted-foreground">{worth}</p> : null}
		</>
	);
}

function TakenChair(chair: TakenProps) {
	const { button, clockOffset, over, place, seat, view } = chair;
	const { mine, round } = view;
	const own = place === mine;
	const turn = round.playing && round.turn === place;
	const Lines = over && isLive(seat) ? EndLines : PlayLines;
	return (
		<li
			aria-current={turn ? "true" : undefined}
			className={cn(
				"poker-chair min-w-0 space-y-1.5 rounded-xl bg-card p-2 shadow-md",
				turn && "ring-2 ring-brand-text"
			)}
			data-own={own ? "" : undefined}
			data-slot={slotOf(place, mine)}
		>
			<div className="poker-player flex items-center justify-between gap-1">
				{own ? <span className="sr-only">Your chair:</span> : null}
				{seat.user && !seat.user.steamId ? (
					<BotChip user={seat.user} />
				) : (
					<UserChip marks={false} user={seat.user} />
				)}
				{button ? <DealerButton /> : null}
			</div>
			<div className="flex min-h-14 items-center gap-2">
				<SeatCards {...chair} />
				<div className="min-w-0 text-xs">
					<p className="font-semibold text-base">
						<Coins amount={seat.stack} />
					</p>
					<Lines {...chair} />
				</div>
			</div>
			{turn && round.endsAt !== null ? (
				<TurnClock clockOffset={clockOffset} endsAt={round.endsAt} />
			) : null}
		</li>
	);
}

function FreeChair({
	button,
	onPick,
	picked,
	place,
	view,
}: {
	button: boolean;
	/** Null when the viewer cannot sit down here. */
	onPick: ((place: number) => void) | null;
	picked: boolean;
	place: number;
	view: PokerView;
}) {
	return (
		<li
			className={cn(
				"poker-chair flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-muted p-2 text-muted-foreground text-sm shadow-md",
				picked && "ring-2 ring-brand-text"
			)}
			data-slot={slotOf(place, view.mine)}
		>
			<span className="flex items-center gap-1.5">
				<ArmchairIcon aria-hidden="true" className="size-4" />
				Free chair
				{button ? <DealerButton /> : null}
			</span>
			{onPick ? (
				<Button
					aria-label={`Sit here, chair ${place + 1}`}
					aria-pressed={picked}
					className="h-10 px-4"
					id={chairId(place)}
					onClick={() => onPick(place)}
					variant="secondary"
				>
					Sit here
				</Button>
			) : null}
		</li>
	);
}

/** One of the six chairs, taken or free. */
export function Chair({
	onPick,
	picked,
	seat,
	...chair
}: ChairProps & {
	onPick: ((place: number) => void) | null;
	picked: boolean;
	seat: PokerSeat | null;
}) {
	return seat ? (
		<TakenChair {...chair} seat={seat} />
	) : (
		<FreeChair
			button={chair.button}
			onPick={onPick}
			picked={picked}
			place={chair.place}
			view={chair.view}
		/>
	);
}
