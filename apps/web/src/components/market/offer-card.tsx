"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { RepeatIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { HistoryTileLink } from "@/components/items/history/history-link";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";
import { MiniItem, UserChip } from "./item-tile";
import { acceptSummary } from "./offer-summary";
import type { OfferSide, TradeOffer, TradeStatus } from "./types";
import { useMarketAction } from "./use-market-action";

const STATUS_LABEL: Record<TradeStatus, string> = {
	accepted: "Accepted",
	cancelled: "Cancelled",
	declined: "Declined",
	expired: "Expired",
	invalid: "Ended",
	pending: "Pending",
};

const STATUS_VARIANT: Record<
	TradeStatus,
	"default" | "secondary" | "outline" | "destructive"
> = {
	accepted: "default",
	cancelled: "destructive",
	declined: "destructive",
	expired: "outline",
	invalid: "outline",
	pending: "secondary",
};

const dateTime = (iso: string) =>
	new Date(iso).toLocaleString("en-US", {
		dateStyle: "medium",
		timeStyle: "short",
	});

function SideColumn({
	side,
	gives,
	label,
}: {
	side: OfferSide;
	gives: boolean;
	label: string;
}) {
	const count = side.items.length;
	return (
		<div className="min-w-0 flex-1 space-y-2">
			<div className="flex items-center justify-between gap-2">
				<Link
					className="min-w-0 text-sm hover:underline"
					href={`/u/${side.user.steamId}` as Route}
					prefetch={false}
				>
					<UserChip user={side.user} />
				</Link>
				<span className="text-muted-foreground shrink-0 text-xs">{label}</span>
			</div>
			<div className="flex min-h-12 flex-wrap gap-1.5">
				{side.credits > 0 ? (
					<span className="inline-flex h-10 items-center gap-1 rounded-md border px-2 font-mono text-xs">
						<CreditsIcon className="size-3.5" />
						{formatCredits(side.credits)}
					</span>
				) : null}
				{side.gems > 0 ? (
					<span className="inline-flex h-10 items-center gap-1 rounded-md border px-2 font-mono text-xs">
						<GemsIcon className="size-3.5" />
						{formatNumber(side.gems)} Gems
					</span>
				) : null}
				{side.items.map((entry) => (
					<HistoryTileLink
						key={entry.inventoryItemId}
						name={plainText(entry.item?.name ?? "item")}
						serial={entry.serial}
					>
						<MiniItem item={entry.item} />
					</HistoryTileLink>
				))}
			</div>
			<p
				className={cn(
					"text-xs",
					count === 0 && "text-muted-foreground",
					count > 0 && (gives ? "text-destructive" : "text-success")
				)}
			>
				{count === 0
					? "No items on this side."
					: `${gives ? "−" : "+"} ${count} ${count === 1 ? "item" : "items"}`}
			</p>
		</div>
	);
}

/** One trade offer (received / sent / history card) with its actions. */
export function OfferCard({
	offer,
	words = [],
}: {
	offer: TradeOffer;
	/** Searched words to mark in the other player's name and the message. */
	words?: readonly string[];
}) {
	const mine = offer.role === "sender" ? offer.sender : offer.partner;
	const theirs = offer.role === "sender" ? offer.partner : offer.sender;
	const pending = offer.status === "pending";
	const summary = acceptSummary(offer);
	const action = useMarketAction(
		(kind: "accept" | "decline" | "cancel", attempt) =>
			api.post(`/api/market/trades/${offer.id}/${kind}`, undefined, attempt),
		{
			success: (_d, kind) =>
				({
					accept: "The trade offer was accepted.",
					cancel: "The trade offer was cancelled.",
					decline: "The trade offer was declined.",
				})[kind],
		}
	);

	let subtitle: string;
	if (pending) {
		subtitle = `Expires ${dateTime(offer.expiresAt)}`;
	} else {
		subtitle = offer.endedAt ? dateTime(offer.endedAt) : "";
	}

	return (
		<article className="rounded-lg border" id={`trade-${offer.id}`}>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
				<div className="flex min-w-0 items-center gap-2 text-sm">
					<RepeatIcon className="text-muted-foreground size-4 shrink-0" />
					<span className="font-medium">
						{offer.role === "sender" ? "To" : "From"}{" "}
						<Highlight text={theirs.user.name} words={words} />
					</span>
					<span className="text-muted-foreground font-mono text-xs">
						#{offer.ref}
					</span>
					<Badge variant={STATUS_VARIANT[offer.status]}>
						{STATUS_LABEL[offer.status]}
					</Badge>
				</div>
				<div className="flex items-center gap-2">
					<span className="text-muted-foreground text-xs" title={subtitle}>
						{pending ? (
							subtitle
						) : (
							<>
								{STATUS_LABEL[offer.status]}{" "}
								{offer.endedAt ? <RelativeTime date={offer.endedAt} /> : null}
							</>
						)}
					</span>
					{pending && offer.role === "partner" ? (
						<>
							<ConfirmButton
								confirmLabel="Accept trade"
								description={
									<>
										You give {summary.give} · You get {summary.get}.
										{summary.oneSided
											? " You receive nothing in return."
											: null}{" "}
										Items move immediately and can't be returned.
									</>
								}
								destructive={summary.oneSided}
								disabled={action.isPending}
								onConfirm={() => action.mutate("accept")}
								size="xs"
								title={`Accept the trade from ${theirs.user.name}?`}
								variant="default"
							>
								Accept
							</ConfirmButton>
							<Button
								disabled={action.isPending}
								onClick={() => action.mutate("decline")}
								size="xs"
								variant="outline"
							>
								Decline
							</Button>
						</>
					) : null}
					{pending && offer.role === "sender" ? (
						<Button
							disabled={action.isPending}
							onClick={() => action.mutate("cancel")}
							size="xs"
							variant="outline"
						>
							Cancel trade
						</Button>
					) : null}
				</div>
			</header>
			<div className="flex flex-col gap-4 p-3 sm:flex-row">
				<SideColumn gives label="You give" side={mine} />
				<div className="bg-border hidden w-px sm:block" />
				<SideColumn gives={false} label="You get" side={theirs} />
			</div>
			<footer className="border-t px-3 py-2 text-sm">
				{offer.message ? (
					<p className="break-words whitespace-pre-line">
						<Highlight text={offer.message} words={words} />
					</p>
				) : (
					<p className="text-muted-foreground">No message.</p>
				)}
			</footer>
		</article>
	);
}
