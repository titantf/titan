"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	CircleDashedIcon,
	LockIcon,
	LogOutIcon,
	UserPlusIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { CreditsIcon } from "@/components/core/currency-icon";
import { avatarSrc } from "@/components/market/item-tile";
import { describeSide } from "@/components/market/offer-summary";
import { smallAvatar } from "@/lib/avatar";
import { countLabel, formatCredits } from "@/lib/format";

import { OfferAmounts, OfferRows, OfferTiles } from "./table-items";
import type { SideMarks } from "./table-view";
import { formatClock, joinedText } from "./table-view";
import type { Presence, TradeState } from "./trade-machine";
import { graceLeft } from "./trade-machine";
import { estimateOffer } from "./trade-safety";
import type { LiveTradeSession, Seat } from "./types";

export const TEAM_NAME: Record<Seat, string> = { blu: "BLU", red: "RED" };

/**
 * A button in the colour of the nearest `data-team`. Utilities, not the
 * `.trade-team-fill` class: they have to beat the button's own variant.
 */
export const TEAM_BUTTON =
	"bg-(--team-fill) text-(--team-ink) hover:bg-(--team-fill)/85";

const PRESENCE_TEXT: Record<Presence, string> = {
	away: "Away from this tab",
	gone: "Left the table",
	here: "At the table",
	picking: "Picking items",
	typing: "Typing",
};

/** The big word on the right of a side's header: its Ready state. */
function ReadyLamp({
	confirmed,
	gone,
	ready,
}: {
	confirmed: boolean;
	gone: string | null;
	ready: boolean;
}) {
	let icon: ReactNode = <CircleDashedIcon className="size-3.5" />;
	let word = "Not ready";
	if (gone) {
		icon = <LogOutIcon className="size-3.5" />;
		word = `Away, ${gone} left`;
	} else if (confirmed) {
		icon = <LockIcon className="size-5" strokeWidth={3} />;
		word = "Confirmed";
	} else if (ready) {
		icon = <CheckIcon className="size-5" strokeWidth={3.5} />;
		word = "Ready";
	}
	const lit = !gone && (ready || confirmed);
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1.5",
				lit
					? "trade-stamp font-display font-extrabold text-xl uppercase leading-none sm:text-2xl"
					: "text-muted-foreground text-xs"
			)}
		>
			{icon}
			{word}
		</span>
	);
}

/**
 * One side of the table in its team colour. The viewer's own side takes
 * `onRemove`; in the final review (`rows`) the items are listed by name.
 */
export function TradeSide({
	className,
	marks,
	now,
	onRemove,
	rows,
	seat,
	session,
	trade,
}: {
	className?: string;
	marks: SideMarks;
	now: number;
	onRemove?: (id: string) => void;
	/** Final review: named rows instead of tiles. */
	rows: boolean;
	seat: Seat;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const side = trade.sides[seat];
	const player = session.players[seat];
	const mine = seat === session.you;
	const value = estimateOffer(side, session.items);
	const grace = graceLeft(trade, seat, now);
	const joined = mine ? null : joinedText(player, now);
	const empty = side.items.length === 0 && side.credits <= 0 && side.gems <= 0;
	const title = mine ? "Your side" : `${player.name}'s side`;
	return (
		<section
			aria-label={`${title}, team ${TEAM_NAME[seat]}`}
			className={cn(
				"trade-side flex flex-col rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			data-gone={grace === null ? undefined : ""}
			data-ready={side.ready && grace === null ? "" : undefined}
			data-team={seat}
			// Focus lands here when the last tile of the side is taken off.
			tabIndex={-1}
		>
			<header className="trade-side-head flex items-center gap-3 px-3 pt-3.5 pb-2.5 sm:px-4">
				<Avatar className="size-9 shrink-0 sm:size-10">
					<AvatarImage alt="" src={smallAvatar(avatarSrc(player.avatar))} />
					<ClassAvatarFallback seed={player.name} />
				</Avatar>
				<div className="min-w-0 flex-1">
					<p className="flex items-center gap-2">
						<span className="truncate font-semibold">
							{mine ? "You" : player.name}
						</span>
						<span className="trade-team-text rounded border border-current/50 px-1 font-bold text-[10px] leading-4 tracking-wide">
							{TEAM_NAME[seat]}
						</span>
					</p>
					<p className="truncate text-xs opacity-75">
						{mine ? player.name : PRESENCE_TEXT[side.presence]}
					</p>
				</div>
				<ReadyLamp
					confirmed={side.confirmed}
					gone={grace === null ? null : formatClock(grace)}
					// Remounts when the state changes, so the stamp lands again.
					key={`${side.ready}-${side.confirmed}`}
					ready={side.ready}
				/>
			</header>
			{joined ? (
				<p className="flex items-center gap-1.5 border-foreground/10 border-b px-3 py-1.5 text-warning text-xs sm:px-4">
					<UserPlusIcon aria-hidden="true" className="size-3.5 shrink-0" />
					{joined}
				</p>
			) : null}
			<div className="min-h-28 flex-1 space-y-3 p-3 sm:min-h-36 sm:p-4">
				{rows ? (
					<OfferRows items={session.items} offer={side} />
				) : (
					<>
						<OfferTiles
							items={session.items}
							marks={marks}
							mine={mine}
							offer={side}
							onRemove={onRemove}
						/>
						<OfferAmounts marks={marks} offer={side} />
					</>
				)}
				{empty && marks.ghosts.length === 0 ? (
					<p className="pt-6 text-center text-muted-foreground text-sm">
						{mine
							? "Nothing on your side yet. Pick items from your inventory."
							: `${player.name} has not put anything down yet.`}
					</p>
				) : null}
			</div>
			<footer className="flex items-end justify-between gap-3 border-foreground/10 border-t px-3 py-2.5 sm:px-4">
				<div className="min-w-0 text-xs">
					<p className="trade-team-text font-semibold uppercase tracking-wide">
						{mine ? "You give" : "You get"}
					</p>
					<p className="truncate text-muted-foreground">{describeSide(side)}</p>
				</div>
				<div className="shrink-0 text-right">
					<p className="flex items-center justify-end gap-1 font-display font-extrabold text-2xl tabular-nums leading-none">
						<CreditsIcon className="size-6" />
						{formatCredits(value.total)}
					</p>
					<p className="mt-0.5 text-muted-foreground text-xs">
						{value.unpriced > 0
							? `estimate, ${countLabel(value.unpriced, "item")} not priced`
							: "estimate"}
					</p>
				</div>
			</footer>
		</section>
	);
}
