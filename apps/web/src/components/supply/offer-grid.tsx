"use client";

import type { SupplyOffer } from "@hype/contracts/supply";

import { newFirst } from "@/hooks/use-news";

import { OfferCard } from "./offer-card";

/** A grid of offer cards: large, or `compact` (four to a row on desktop). */
export function OfferGrid({
	offers,
	newIds,
	serverNow,
	compact = false,
	priority = false,
	onOrder,
	onExpire,
}: {
	offers: SupplyOffer[];
	/** What came since the player's last visit (#1559): marked, and first. */
	newIds: ReadonlySet<string>;
	/** `now` of the response that carried the offers. */
	serverNow: string;
	compact?: boolean;
	/** The grid is the first thing on the page: load its first row eagerly. */
	priority?: boolean;
	onOrder: (offer: SupplyOffer) => void;
	onExpire: () => void;
}) {
	return (
		<div
			className={
				compact
					? "grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 md:grid-cols-3 lg:grid-cols-4"
					: "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
			}
		>
			{newFirst(offers, (offer) => newIds.has(offer.id)).map((offer, index) => (
				<OfferCard
					compact={compact}
					isNew={newIds.has(offer.id)}
					key={offer.id}
					offer={offer}
					onExpire={onExpire}
					onOrder={onOrder}
					priority={priority && index < (compact ? 4 : 3)}
					serverNow={serverNow}
				/>
			))}
		</div>
	);
}
