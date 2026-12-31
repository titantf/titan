"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { afterTradeTax } from "@hype/contracts/trade-tax-limits";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { RepeatIcon } from "lucide-react";
import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { HistoryTileLink } from "@/components/items/history/history-link";
import { ItemTile } from "@/components/items/item-tile";
import { PetBriefs } from "@/components/pets/pet-brief";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { TodoMark } from "@/components/site/section-count";
import { NewHere } from "@/components/site/section-visit";
import { FinishedTrade } from "@/components/trade-reputation/finished-trade";
import { TradeScore } from "@/components/trade-reputation/trade-score";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { acceptSummary, goneFrom } from "./offer-summary";
import { SideWords } from "./side-words";
import { TradeTaxNote } from "./trade-tax-note";
import type { OfferSide, TradeOffer, TradeStatus } from "./types";
import { useMarketAction } from "./use-market-action";
import { UserChip } from "./user-chip";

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
	taxPercent,
}: {
	side: OfferSide;
	gives: boolean;
	label: string;
	taxPercent?: number;
}) {
	const t = useT();
	const count = side.items.length;
	return (
		<div className="min-w-0 flex-1 space-y-2">
			<div className="flex items-center justify-between gap-2">
				<UserChip className="min-w-0 text-sm" user={side.user} />
				<span className="shrink-0 text-muted-foreground text-xs">{label}</span>
			</div>
			<div className="flex min-h-12 flex-wrap gap-1.5 max-sm:empty:hidden">
				{side.credits > 0 ? (
					<span className="inline-flex h-10 items-center rounded-md border px-2 text-xs">
						<CurrencyAmount
							amount={side.credits}
							currency="credits"
							iconClassName="size-3.5"
						/>
					</span>
				) : null}
				{side.gems > 0 ? (
					<span className="inline-flex h-10 items-center rounded-md border px-2 text-xs">
						<CurrencyAmount
							amount={side.gems}
							currency="gems"
							iconClassName="size-3.5"
						/>
					</span>
				) : null}
				{side.items.map((entry) => (
					<HistoryTileLink
						key={entry.inventoryItemId}
						name={plainText(entry.item?.name ?? "item")}
						serial={entry.serial}
					>
						<ItemTile
							className={entry.gone ? "opacity-40" : undefined}
							item={entry.item}
							size={40}
							tooltip={!entry.serial}
						/>
					</HistoryTileLink>
				))}
			</div>
			<TradeTaxNote
				amounts={side}
				percent={taxPercent}
				receiver={gives ? "They get" : "You get"}
			/>
			<PetBriefs entries={side.items} />
			<p
				className={cn(
					"text-xs",
					count === 0 && "text-muted-foreground",
					count > 0 && (gives ? "text-destructive" : "text-success")
				)}
			>
				{count === 0
					? t("No items on this side.")
					: `${gives ? "−" : "+"} ${count === 1 ? t("1 item") : t("{count} items", { count })}`}
			</p>
		</div>
	);
}

/** What an accept moves, with the trade tax (#147) off what comes in. */
function AcceptTerms({
	mine,
	oneSided,
	taxPercent = 0,
	theirs,
}: {
	mine: OfferSide;
	oneSided: boolean;
	taxPercent?: number;
	theirs: OfferSide;
}) {
	const taxed = taxPercent > 0 && (theirs.credits > 0 || theirs.gems > 0);
	return (
		<>
			You give <SideWords side={mine} /> · You get{" "}
			<SideWords side={afterTradeTax(theirs, taxPercent)} />
			{taxed ? ` after the ${taxPercent}% trade tax.` : "."}
			{oneSided ? " You receive nothing in return." : null} Items move
			immediately and can't be returned.
		</>
	);
}

/** What this player still needs before they can accept, or null (#2217). */
function useShortOf(offer: TradeOffer) {
	const balances = useMe().data?.balances;
	if (!balances || offer.status !== "pending" || offer.role !== "partner") {
		return null;
	}
	const currency = (["credits", "gems"] as const).find(
		(c) => offer.partner[c] > balances[c]
	);
	return currency
		? { amount: offer.partner[currency] - balances[currency], currency }
		: null;
}

/** What the player who got the offer still needs for it. */
function ShortNote({ offer }: { offer: TradeOffer }) {
	const short = useShortOf(offer);
	return short ? (
		<MissingNote {...short} className="text-muted-foreground" />
	) : null;
}

/** An item of an open offer was sold, used or traded in the meantime. */
function GoneNote({ offer }: { offer: TradeOffer }) {
	const t = useT();
	const gone = goneFrom(offer);
	if (!gone) {
		return null;
	}
	return (
		<p className="text-destructive">
			{gone === "mine"
				? t(
						"You no longer have an item in this offer, so it can't be accepted now."
					)
				: t(
						"{name} no longer has an item in this offer, so it can't be accepted now.",
						{ name: gone.name }
					)}
		</p>
	);
}

/** Accept, or the way to what is missing for it. */
function AcceptButton({
	busy,
	offer,
	onAccept,
}: {
	busy: boolean;
	offer: TradeOffer;
	onAccept: () => void;
}) {
	const t = useT();
	const short = useShortOf(offer);
	const { oneSided } = acceptSummary(offer);
	if (goneFrom(offer)) {
		return null;
	}
	if (short) {
		return <GetCurrencyButton {...short} size="xs" />;
	}
	return (
		<ConfirmButton
			busy={busy}
			confirmLabel={t("Accept trade")}
			description={
				<AcceptTerms
					mine={offer.partner}
					oneSided={oneSided}
					taxPercent={offer.taxPercent}
					theirs={offer.sender}
				/>
			}
			destructive={oneSided}
			onConfirm={onAccept}
			size="xs"
			title={t("Accept the trade from {name}?", {
				name: offer.sender.user.name,
			})}
			variant="default"
		>
			{t("Accept")}
		</ConfirmButton>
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
	const t = useT();
	const mine = offer.role === "sender" ? offer.sender : offer.partner;
	const theirs = offer.role === "sender" ? offer.partner : offer.sender;
	const pending = offer.status === "pending";
	const action = useMarketAction(
		(kind: "accept" | "decline" | "cancel", attempt) =>
			api.post(
				`/api/market/trades/${offer.id}/${kind}`,
				// The items and the tax on this card: others now are refused, not taken.
				kind === "accept"
					? { looks: offer.looks, taxPercent: offer.taxPercent ?? 0 }
					: undefined,
				attempt
			),
		{
			success: (_d, kind) =>
				({
					accept: t("The trade offer was accepted."),
					cancel: t("The trade offer was cancelled."),
					decline: t("The trade offer was declined."),
				})[kind],
		}
	);

	let subtitle: string;
	if (pending) {
		subtitle = t("Expires {date}", { date: dateTime(offer.expiresAt) });
	} else {
		subtitle = offer.endedAt ? dateTime(offer.endedAt) : "";
	}

	return (
		<article className="rounded-lg bg-tint" id={`trade-${offer.id}`}>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
				<div className="flex min-w-0 flex-wrap items-center gap-2 text-sm max-sm:w-full">
					<RepeatIcon className="size-4 shrink-0 text-muted-foreground" />
					<span className="font-medium">
						{offer.role === "sender" ? t("To") : t("From")}{" "}
						<Highlight text={theirs.user.name} words={words} />
					</span>
					{/* The score and "New" come after the card is drawn. On a phone
					    they have a line that is always there, beside the number, so
					    the offer below stays where it is (#1424). */}
					<span className="flex min-h-5 items-center gap-2 max-sm:order-last max-sm:w-full sm:contents">
						<TradeScore always={pending} steamId={theirs.user.steamId} />
						<span className="font-mono text-muted-foreground text-xs">
							#{offer.ref}
						</span>
						{pending && offer.role === "partner" ? (
							<TodoMark
								className="sm:order-1"
								id={offer.id}
								kinds={["trade-offer"]}
							/>
						) : (
							<NewHere className="sm:order-1" id={offer.id} />
						)}
					</span>
					<Badge variant={STATUS_VARIANT[offer.status]}>
						{t(STATUS_LABEL[offer.status])}
					</Badge>
				</div>
				<div className="flex items-center gap-2">
					<span className="text-muted-foreground text-xs" title={subtitle}>
						{pending ? (
							subtitle
						) : (
							<>
								{t(STATUS_LABEL[offer.status])}{" "}
								{offer.endedAt ? <RelativeTime date={offer.endedAt} /> : null}
							</>
						)}
					</span>
					{pending && offer.role === "partner" ? (
						<>
							<AcceptButton
								busy={action.isPending}
								offer={offer}
								onAccept={() => action.mutate("accept")}
							/>
							<Button
								busy={action.isPending}
								onClick={() => action.mutate("decline")}
								size="xs"
								variant="outline"
							>
								{t("Decline")}
							</Button>
						</>
					) : null}
					{pending && offer.role === "sender" ? (
						<Button
							busy={action.isPending}
							onClick={() => action.mutate("cancel")}
							size="xs"
							variant="outline"
						>
							{t("Cancel trade")}
						</Button>
					) : null}
				</div>
			</header>
			<div className="flex flex-col gap-4 p-3 sm:flex-row">
				<SideColumn
					gives
					label={t("You give")}
					side={mine}
					taxPercent={offer.taxPercent}
				/>
				<div className="hidden w-px bg-border sm:block" />
				<SideColumn
					gives={false}
					label={t("You get")}
					side={theirs}
					taxPercent={offer.taxPercent}
				/>
			</div>
			<footer className="space-y-2 border-t px-3 py-2 text-sm">
				<GoneNote offer={offer} />
				<ShortNote offer={offer} />
				{offer.message ? (
					<p className="whitespace-pre-line break-words">
						<Highlight text={offer.message} words={words} />
					</p>
				) : (
					<p className="text-muted-foreground">{t("No message.")}</p>
				)}
				{offer.status === "accepted" ? (
					<FinishedTrade name={theirs.user.name} offer={offer} />
				) : null}
			</footer>
		</article>
	);
}
