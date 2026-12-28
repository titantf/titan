"use client";

import {
	INVITE_TTL_MS,
	inviteLeft,
	type TradeState,
	type ViewerAction,
} from "@hype/contracts/live-trade-rules";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowLeftRightIcon,
	ArrowUpDownIcon,
	UserPlusIcon,
} from "lucide-react";
import { avatarSrc } from "@/components/market/user-chip";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { formatClock, joinedText } from "./table-view";
import { TEAM_BUTTON, TEAM_NAME } from "./trade-side";
import {
	type LiveTradeSession,
	otherSeat,
	type Seat,
	type TradePlayer,
} from "./types";

function SeatPicture({
	className,
	player,
}: {
	className?: string;
	player: TradePlayer;
}) {
	return (
		<PlayerPicture
			className={className}
			player={{ ...player, avatar: avatarSrc(player.avatar) }}
		/>
	);
}

/** How much of the invite's minute is left, as a bar and a clock. */
function InviteClock({ left }: { left: number }) {
	return (
		<div className="flex items-center gap-3">
			<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
				<div
					className="trade-countdown trade-team-fill h-full rounded-full"
					style={{ width: `${(left / INVITE_TTL_MS) * 100}%` }}
				/>
			</div>
			<span className="font-semibold text-sm tabular-nums">
				{formatClock(left)}
			</span>
		</div>
	);
}

function SeatCard({
	caption,
	lit,
	name,
	player,
	seat,
}: {
	caption: string;
	lit: boolean;
	name: string;
	player: TradePlayer;
	seat: Seat;
}) {
	return (
		<div
			className="trade-side flex items-center gap-4 rounded-2xl p-4 sm:flex-col sm:py-8 sm:text-center"
			data-ready={lit ? "" : undefined}
			data-team={seat}
		>
			<SeatPicture
				className={cn("size-14 shrink-0 sm:size-20", !lit && "opacity-60")}
				player={player}
			/>
			<div className="min-w-0 space-y-1">
				<p className="trade-team-text font-bold text-xs tracking-wide">
					{TEAM_NAME[seat]}
				</p>
				<p className="flex items-center gap-2 sm:justify-center">
					<span className="truncate font-display font-extrabold text-2xl uppercase leading-none sm:text-3xl">
						{name}
					</span>
					<PlayerBadges steamId={player.steamId} />
				</p>
				<p className="text-muted-foreground text-sm">{caption}</p>
			</div>
		</div>
	);
}

/**
 * The inviter's wait: the table with their own seat taken and the other
 * seat still empty, the invite's minute running down, and a way out.
 */
export function InviteWaiting({
	now,
	onAction,
	session,
	trade,
}: {
	now: number;
	onAction: (action: ViewerAction) => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const them = otherSeat(session.you);
	const partner = session.players[them];
	const left = inviteLeft(trade, now);
	return (
		<div className="space-y-4">
			<div className="relative grid gap-3 sm:grid-cols-2 sm:gap-4">
				<SeatCard
					caption="You are at the table"
					lit
					name="You"
					player={session.players[session.you]}
					seat={session.you}
				/>
				<span
					aria-hidden="true"
					className="trade-seam z-10 mx-auto -my-6 flex size-9 items-center justify-center rounded-full text-muted-foreground sm:absolute sm:top-1/2 sm:left-1/2 sm:m-0 sm:-translate-x-1/2 sm:-translate-y-1/2"
				>
					<ArrowUpDownIcon className="size-4 sm:hidden" />
					<ArrowLeftRightIcon className="hidden size-4 sm:block" />
				</span>
				<SeatCard
					caption="Has not sat down yet"
					lit={false}
					name={partner.name}
					player={partner}
					seat={them}
				/>
			</div>
			<div className="space-y-3 rounded-2xl bg-card p-4" data-team={them}>
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0 space-y-0.5">
						<p className="font-medium" role="status">
							Waiting for {partner.name} to accept
						</p>
						<p className="text-muted-foreground text-sm">
							The invite ends by itself when the time runs out. Nothing is on
							the table yet.
						</p>
					</div>
					<Button
						onClick={() => onAction({ type: "cancel" })}
						variant="outline"
					>
						Cancel invite
					</Button>
				</div>
				<InviteClock left={left} />
			</div>
		</div>
	);
}

/** Over whatever page the player is on: bottom right, on a phone above the bar. */
export const FLOATING =
	"trade-notice-in fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 shadow-xl md:inset-x-auto md:right-6 md:bottom-6 md:w-96";

/** The invited player's request. It does not take focus. */
export function InviteCard({
	busy = false,
	className,
	from,
	left,
	now,
	onAnswer,
}: {
	/** An answer is on its way: both buttons wait. */
	busy?: boolean;
	className?: string;
	from: TradePlayer;
	/** Milliseconds until the invite ends by itself. */
	left: number;
	now: number;
	onAnswer: (answer: "accept" | "decline") => void;
}) {
	const note = joinedText(from, now);
	return (
		<section
			aria-label={`Live trade invite from ${from.name}`}
			className={cn("overflow-hidden rounded-2xl bg-card", className)}
			data-team="red"
		>
			<div className="trade-team-fill h-1" />
			<div className="space-y-3 p-4">
				<div className="flex items-center gap-3">
					<SeatPicture className="size-11 shrink-0" player={from} />
					<div className="min-w-0">
						<p className="font-semibold leading-tight">
							<ReadFlairName nameColor={from.nameColor} steamId={from.steamId}>
								{from.name}
							</ReadFlairName>{" "}
							<PlayerLevel className="align-middle" steamId={from.steamId} />{" "}
							invites you to a live trade
						</p>
						<p className="text-muted-foreground text-sm">
							You both put items on one table. Nothing moves until you both
							confirm.
						</p>
					</div>
				</div>
				{note ? (
					<p className="flex items-center gap-1.5 text-warning text-xs">
						<UserPlusIcon aria-hidden="true" className="size-3.5 shrink-0" />
						{note}
					</p>
				) : null}
				<InviteClock left={left} />
				<div className="flex gap-2">
					<Button
						className="flex-1"
						disabled={busy}
						onClick={() => onAnswer("decline")}
						variant="outline"
					>
						Decline
					</Button>
					<Button
						className={cn(TEAM_BUTTON, "flex-1")}
						data-team="blu"
						disabled={busy}
						onClick={() => onAnswer("accept")}
					>
						Accept
					</Button>
				</div>
			</div>
		</section>
	);
}
