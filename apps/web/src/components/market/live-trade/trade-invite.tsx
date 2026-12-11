"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowLeftRightIcon,
	ArrowUpDownIcon,
	UserPlusIcon,
} from "lucide-react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { avatarSrc } from "@/components/market/item-tile";
import { formatClock, joinedText } from "./table-view";
import type { TradeState, ViewerAction } from "./trade-machine";
import { INVITE_TTL_MS, inviteLeft } from "./trade-machine";
import { TEAM_BUTTON, TEAM_NAME } from "./trade-side";
import type { LiveTradeSession, Seat, TradePlayer } from "./types";
import { otherSeat } from "./types";

function PlayerAvatar({
	className,
	player,
}: {
	className?: string;
	player: TradePlayer;
}) {
	return (
		<Avatar className={className}>
			<AvatarImage alt="" src={avatarSrc(player.avatar)} />
			<ClassAvatarFallback seed={player.name} />
		</Avatar>
	);
}

/** How much of the invite's minute is left, as a bar and a clock. */
function InviteClock({ left }: { left: number }) {
	return (
		<div className="flex items-center gap-3">
			<div className="bg-foreground/10 h-1.5 flex-1 overflow-hidden rounded-full">
				<div
					className="trade-countdown trade-team-fill h-full rounded-full"
					style={{ width: `${(left / INVITE_TTL_MS) * 100}%` }}
				/>
			</div>
			<span className="text-sm font-semibold tabular-nums">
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
			<PlayerAvatar
				className={cn("size-14 shrink-0 sm:size-20", !lit && "opacity-60")}
				player={player}
			/>
			<div className="min-w-0 space-y-1">
				<p className="trade-team-text text-xs font-bold tracking-wide">
					{TEAM_NAME[seat]}
				</p>
				<p className="font-display truncate text-2xl leading-none font-extrabold uppercase sm:text-3xl">
					{name}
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
					className="trade-seam text-muted-foreground z-10 mx-auto -my-6 flex size-9 items-center justify-center rounded-full sm:absolute sm:top-1/2 sm:left-1/2 sm:m-0 sm:-translate-x-1/2 sm:-translate-y-1/2"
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
			<div
				className="bg-card space-y-3 rounded-2xl border p-4"
				data-team={them}
			>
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

/**
 * The invited player's request. It floats over whatever page they are on
 * (bottom right; above the tab bar on a phone) and does not take focus.
 */
export function IncomingInvite({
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
	const from = session.players[otherSeat(session.you)];
	const note = joinedText(from, now);
	return (
		<section
			aria-label={`Live trade invite from ${from.name}`}
			className="trade-notice-in bg-card fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 overflow-hidden rounded-2xl border shadow-xl md:inset-x-auto md:right-6 md:bottom-6 md:w-96"
			data-team={otherSeat(session.you)}
		>
			<div className="trade-team-fill h-1" />
			<div className="space-y-3 p-4">
				<div className="flex items-center gap-3">
					<PlayerAvatar className="size-11 shrink-0" player={from} />
					<div className="min-w-0">
						<p className="leading-tight font-semibold">
							{from.name} invites you to a live trade
						</p>
						<p className="text-muted-foreground text-sm">
							You both put items on one table. Nothing moves until you both
							confirm.
						</p>
					</div>
				</div>
				{note ? (
					<p className="text-warning flex items-center gap-1.5 text-xs">
						<UserPlusIcon aria-hidden="true" className="size-3.5 shrink-0" />
						{note}
					</p>
				) : null}
				<InviteClock left={inviteLeft(trade, now)} />
				<div className="flex gap-2">
					<Button
						className="flex-1"
						onClick={() => onAction({ type: "decline" })}
						variant="outline"
					>
						Decline
					</Button>
					<Button
						className={cn(TEAM_BUTTON, "flex-1")}
						data-team={session.you}
						onClick={() => onAction({ type: "accept" })}
					>
						Accept
					</Button>
				</div>
			</div>
		</section>
	);
}
