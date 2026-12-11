"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button, buttonVariants } from "@hype/ui/components/button";
import type { LucideIcon } from "lucide-react";
import {
	BanIcon,
	CheckIcon,
	ClockIcon,
	LogOutIcon,
	PackageXIcon,
	XIcon,
} from "lucide-react";
import Link from "next/link";

import { describeSide } from "@/components/market/offer-summary";

import { OfferRows } from "./table-items";
import type { EndReason, TradeState } from "./trade-machine";
import { GONE_GRACE_MS, IDLE_TIMEOUT_MS, INVITE_TTL_MS } from "./trade-machine";
import { TEAM_NAME } from "./trade-side";
import type { LiveTradeSession, Seat } from "./types";
import { otherSeat } from "./types";

const minutes = (ms: number) => {
	const n = Math.round(ms / 60_000);
	return n === 1 ? "1 minute" : `${n} minutes`;
};

function Got({
	seat,
	session,
	title,
	trade,
}: {
	/** Whose offer is listed: the side that gave it. */
	seat: Seat;
	session: LiveTradeSession;
	title: string;
	trade: TradeState;
}) {
	const offer = trade.sides[seat];
	const getter = otherSeat(seat);
	const empty =
		offer.items.length === 0 && offer.credits <= 0 && offer.gems <= 0;
	return (
		<section
			aria-label={title}
			className="trade-side rounded-2xl"
			data-ready=""
			data-team={getter}
		>
			<header className="trade-side-head flex items-baseline justify-between gap-3 px-4 pt-3.5 pb-2.5">
				<h2 className="font-display font-extrabold text-xl uppercase leading-none">
					{title}
				</h2>
				<span className="font-bold text-[10px] tracking-wide">
					{TEAM_NAME[getter]}
				</span>
			</header>
			<div className="px-4 py-2">
				{empty ? (
					<p className="py-4 text-muted-foreground text-sm">Nothing.</p>
				) : (
					<OfferRows items={session.items} offer={offer} />
				)}
			</div>
		</section>
	);
}

/** The trade happened: what each player got, and where to go next. */
export function TradeDone({
	onAgain,
	session,
	trade,
}: {
	onAgain?: () => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	return (
		<div className="space-y-4">
			<div className="space-y-1.5">
				<p className="flex items-center gap-2 font-display font-extrabold text-3xl uppercase leading-none sm:text-4xl">
					<CheckIcon
						aria-hidden="true"
						className="size-7 text-success"
						strokeWidth={3.5}
					/>
					Trade complete
				</p>
				<p className="max-w-prose text-muted-foreground" role="status">
					You got {describeSide(trade.sides[them])} from {partner}. It is in
					your inventory now. The trade is in your history as #{session.ref}.
				</p>
			</div>
			<div className="grid gap-3 md:grid-cols-2 md:gap-4">
				<Got seat={them} session={session} title="You got" trade={trade} />
				<Got
					seat={you}
					session={session}
					title={`${partner} got`}
					trade={trade}
				/>
			</div>
			<div className="flex flex-wrap gap-2">
				<Link className={buttonVariants()} href="/inventory">
					Open inventory
				</Link>
				<Link
					className={buttonVariants({ variant: "outline" })}
					href="/trading?view=history"
				>
					Trade history
				</Link>
				{onAgain ? (
					<Button onClick={onAgain} variant="ghost">
						Trade with {partner} again
					</Button>
				) : null}
			</div>
		</div>
	);
}

const ICON: Record<EndReason, LucideIcon> = {
	cancelled: XIcon,
	declined: BanIcon,
	gone: LogOutIcon,
	invite_expired: ClockIcon,
	item_unavailable: PackageXIcon,
	timed_out: ClockIcon,
};

/** Title and one sentence for the way a trade ended, as the viewer sees it. */
export function endingText(
	trade: TradeState,
	session: LiveTradeSession
): { text: string; title: string } {
	const { you } = session;
	const partner = session.players[otherSeat(you)].name;
	const { end } = trade;
	const byYou = end?.by === you;
	const item = end?.itemId ? session.items[end.itemId] : undefined;
	const itemName = item
		? `${item.item.quality} ${plainText(item.item.name)}`
		: "An item";
	switch (end?.reason) {
		case "declined":
			return byYou
				? { text: "The invite is closed.", title: "You declined the invite" }
				: {
						text: "They do not want to trade right now.",
						title: `${partner} declined`,
					};
		case "invite_expired":
			return {
				text: `The invite ran out after ${minutes(INVITE_TTL_MS)}.`,
				title:
					you === "red" ? `${partner} did not answer` : "The invite ran out",
			};
		case "cancelled":
			return {
				text: "The table is closed for both of you.",
				title: byYou
					? "You cancelled the trade"
					: `${partner} cancelled the trade`,
			};
		case "gone":
			return {
				text: `${byYou ? "You were" : "They were"} away for more than ${minutes(GONE_GRACE_MS)}, so the trade was cancelled.`,
				title: byYou
					? "You were away too long"
					: `${partner} left and did not come back`,
			};
		case "timed_out":
			return {
				text: `Nobody changed anything or wrote a message for ${minutes(IDLE_TIMEOUT_MS)}.`,
				title: "The table closed",
			};
		case "item_unavailable":
			return {
				text: `${itemName} left ${byYou ? "your" : `${partner}'s`} inventory during the final review, so the trade was cancelled.`,
				title: "An item was no longer available",
			};
		default:
			return { text: "", title: "The trade ended" };
	}
}

/** Every ending where nothing was traded, in one calm panel. */
export function TradeEnded({
	onAgain,
	session,
	trade,
}: {
	onAgain?: () => void;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { text, title } = endingText(trade, session);
	const Icon = ICON[trade.end?.reason ?? "cancelled"];
	const partner = session.players[otherSeat(session.you)].name;
	return (
		<div className="rounded-2xl border bg-card px-4 py-10 text-center sm:py-14">
			<span className="mx-auto flex size-12 items-center justify-center rounded-full bg-tint text-muted-foreground">
				<Icon aria-hidden="true" className="size-6" />
			</span>
			<h2 className="mt-4 text-balance font-display font-extrabold text-2xl uppercase leading-none sm:text-3xl">
				{title}
			</h2>
			<p className="mx-auto mt-2 max-w-md text-muted-foreground" role="status">
				{text}
			</p>
			<p className="mx-auto mt-4 inline-flex items-center gap-1.5 rounded-full bg-tint px-3 py-1 font-medium text-sm">
				<CheckIcon aria-hidden="true" className="size-4 text-success" />
				Nothing moved. Your items, credits and gems are where they were.
			</p>
			<div className="mt-6 flex flex-wrap justify-center gap-2">
				{onAgain ? (
					<Button onClick={onAgain}>Invite {partner} again</Button>
				) : null}
				<Link
					className={buttonVariants({ variant: "outline" })}
					href="/trading"
				>
					Back to trade offers
				</Link>
			</div>
		</div>
	);
}
