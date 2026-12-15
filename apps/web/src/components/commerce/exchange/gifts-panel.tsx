"use client";

import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { SendIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { MiniItem, UserChip } from "@/components/market/item-tile";
import { describeSide } from "@/components/market/offer-summary";
import type { OfferSide, TradeOffer } from "@/components/market/types";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";

import { useInvalidateCommerce } from "../hooks";
import { SAMPLE_GIFT_OFFERS } from "./exchange-sample";
import { SendDialog } from "./send-dialog";
import type { CursorPage } from "./types";

const isEmpty = (side: OfferSide) =>
	side.items.length === 0 && side.credits <= 0 && side.gems <= 0;

/** A pending offer where the receiving side gives nothing: a gift. */
const isGift = (offer: TradeOffer) =>
	offer.status === "pending" && isEmpty(offer.partner);

function useOffers(box: "received" | "sent") {
	return useQuery({
		queryFn: () =>
			api.get<CursorPage<TradeOffer>>("/api/market/trades", {
				box,
				limit: 50,
			}),
		queryKey: [...MARKET_KEY, "trades", "hub", box],
	});
}

/** The gifts each way, and how many other pending offers there are. */
function splitOffers(boxes: {
	received: CursorPage<TradeOffer>;
	sent: CursorPage<TradeOffer>;
}) {
	const gifts = boxes.received.items.filter(isGift);
	const sends = boxes.sent.items.filter(isGift);
	const others =
		boxes.received.items.length +
		boxes.sent.items.length -
		gifts.length -
		sends.length;
	return { gifts, others, sends };
}

function GiftRow({ offer }: { offer: TradeOffer }) {
	const invalidateCommerce = useInvalidateCommerce();
	const received = offer.role === "partner";
	const other = received ? offer.sender : offer.partner;
	const what = describeSide(offer.sender);
	const action = useMarketAction(
		(kind: "accept" | "decline" | "cancel", attempt) =>
			api.post(`/api/market/trades/${offer.id}/${kind}`, undefined, attempt),
		{
			onSuccess: () => {
				invalidateCommerce();
			},
			success: (_data, kind) =>
				({
					accept: `You accepted ${what} from ${other.user.name}.`,
					cancel: "The offer was cancelled. Nothing was sent.",
					decline: "The gift was declined. Nothing changed.",
				})[kind],
		}
	);
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-2.5 py-2 hover:bg-tint">
			<div className="min-w-0 flex-1 basis-56 space-y-1">
				<div className="flex flex-wrap items-center gap-x-2 text-sm">
					<span className="text-muted-foreground">
						{received ? "From" : "To"}
					</span>
					<UserChip user={other.user} />
				</div>
				<p className="font-medium text-sm">{what}</p>
				{offer.sender.items.length > 0 ? (
					<div className="flex flex-wrap gap-1">
						{offer.sender.items.slice(0, 8).map((entry) => (
							<MiniItem item={entry.item} key={entry.inventoryItemId} />
						))}
					</div>
				) : null}
				{offer.message ? (
					<p className="line-clamp-2 break-words text-muted-foreground text-sm">
						{offer.message}
					</p>
				) : null}
				<p className="text-muted-foreground text-xs">
					<RelativeTime date={offer.expiresAt} prefix="Expires" withTitle />
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-2">
				{received ? (
					<>
						<ConfirmButton
							confirmLabel="Accept gift"
							description={`You receive ${what}. Nothing leaves your account. It arrives right away and cannot be sent back from here.`}
							disabled={action.isPending}
							onConfirm={() => action.mutate("accept")}
							title={`Accept the gift from ${other.user.name}?`}
							variant="default"
						>
							Accept
						</ConfirmButton>
						<Button
							disabled={action.isPending}
							onClick={() => action.mutate("decline")}
							size="sm"
							variant="outline"
						>
							Decline
						</Button>
					</>
				) : (
					<Button
						disabled={action.isPending}
						onClick={() => action.mutate("cancel")}
						size="sm"
						variant="outline"
					>
						Cancel offer
					</Button>
				)}
			</div>
		</li>
	);
}

function GiftLists({ gifts, others, sends }: ReturnType<typeof splitOffers>) {
	return (
		<>
			{gifts.length + sends.length === 0 ? (
				<p className="rounded-lg bg-tint px-3 py-3 text-muted-foreground text-sm">
					No gifts are waiting. When a player sends you something, or you send
					something that has not been accepted yet, it shows here.
				</p>
			) : null}
			{gifts.length > 0 ? (
				<div className="mb-2">
					<h3 className="mb-1 font-medium text-sm">Gifts for you</h3>
					<ul>
						{gifts.map((offer) => (
							<GiftRow key={offer.id} offer={offer} />
						))}
					</ul>
				</div>
			) : null}
			{sends.length > 0 ? (
				<div>
					<h3 className="mb-1 font-medium text-sm">Waiting to be accepted</h3>
					<ul>
						{sends.map((offer) => (
							<GiftRow key={offer.id} offer={offer} />
						))}
					</ul>
				</div>
			) : null}
			{others > 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					You also have {others} pending trade{" "}
					{others === 1 ? "offer" : "offers"} that ask for something in return.{" "}
					<Link className="underline underline-offset-4" href="/trading">
						Open trading
					</Link>
				</p>
			) : null}
		</>
	);
}

/**
 * Send and gifts on the exchange dashboard: the Send button, gifts waiting
 * for the player to accept, and the player's own sends that the receiver has
 * not answered yet. Other trade offers stay on /trading.
 */
export function GiftsPanel() {
	const [sending, setSending] = useState(false);
	const received = useOffers("received");
	const sent = useOffers("sent");
	const boxes =
		received.data && sent.data
			? { received: received.data, sent: sent.data }
			: undefined;

	return (
		<section
			aria-labelledby="send-heading"
			className="rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="mb-3 flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2
						className="font-display font-extrabold text-xl uppercase"
						id="send-heading"
					>
						Send and gifts
					</h2>
					<p className="text-muted-foreground text-sm">
						Send credits, gems or items to a player. They accept, then it moves.
					</p>
				</div>
				<Button onClick={() => setSending(true)}>
					<SendIcon />
					Send
				</Button>
			</div>
			<QueryView
				data={boxes}
				error={received.error ?? sent.error}
				errorTitle="Couldn't load your gifts"
				label="Loading your gifts"
				onRetry={() => {
					received.refetch();
					sent.refetch();
				}}
				sample={SAMPLE_GIFT_OFFERS}
			>
				{(loaded) => <GiftLists {...splitOffers(loaded)} />}
			</QueryView>
			<SendDialog onOpenChange={setSending} open={sending} />
		</section>
	);
}
