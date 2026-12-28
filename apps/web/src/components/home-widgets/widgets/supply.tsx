"use client";

import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import { useSupplyPage } from "@/components/supply/hooks";
import { TimeLeft } from "@/components/supply/time-left";
import { useT } from "@/i18n/provider";
import { formatNumber } from "@/lib/format";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";

const endsAtMs = (offer: SupplyOffer): number =>
	offer.endsAt ? Date.parse(offer.endsAt) : Number.POSITIVE_INFINITY;

/** Today's daily drop first, then the daily deals, then staff offers (#939). */
const ROTATION_RANK = { deal: 1, drop: 0 } as const;
const rotationRank = (offer: SupplyOffer): number =>
	offer.rotation ? ROTATION_RANK[offer.rotation] : 2;

/**
 * The offers on sale now, at most `limit`: today's daily drop, then the daily
 * deals, then exclusive offers (only sold here), then the
 * soonest ending; offers without an end come last, in the store's own order.
 */
export function todaysDeals(offers: SupplyOffer[], limit = 3): SupplyOffer[] {
	return offers
		.filter((offer) => offer.state === "live")
		.sort(
			(a, b) =>
				rotationRank(a) - rotationRank(b) ||
				Number(b.exclusive) - Number(a.exclusive) ||
				endsAtMs(a) - endsAtMs(b) ||
				a.sort - b.sort
		)
		.slice(0, limit);
}

function DealRow({
	offer,
	serverNow,
	onExpire,
}: {
	offer: SupplyOffer;
	serverNow: string;
	onExpire: () => void;
}) {
	const [main] = offer.items;
	return (
		<li>
			<Link
				className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-background/70"
				href="/supply"
			>
				{/* The offer's item opens its preview card, as on the store page. */}
				<ItemTile
					beside={main?.name === offer.title ? "name" : undefined}
					className="cursor-[inherit]"
					item={main ?? null}
					size={40}
					tooltip={false}
				/>
				<DealText offer={offer} onExpire={onExpire} serverNow={serverNow} />
			</Link>
		</li>
	);
}

/** The offer's title, price, stock and time left. */
function DealText({
	offer,
	serverNow,
	onExpire,
}: {
	offer: SupplyOffer;
	serverNow: string;
	onExpire: () => void;
}) {
	const t = useT();
	return (
		<span className="min-w-0 flex-1">
			<span className="line-clamp-2 font-semibold text-sm">
				{offer.exclusive ? (
					<span
						className="mr-1.5 rounded-full bg-brand px-1.5 py-px font-semibold text-[10px] text-brand-foreground uppercase"
						title={t("Only sold here")}
					>
						{t("Only here")}
					</span>
				) : null}
				{offer.title}
			</span>
			<span className="block truncate text-muted-foreground text-xs tabular-nums">
				{offer.compareAtPrice ? (
					<s className="mr-1">
						<CurrencyAmount
							amount={offer.compareAtPrice}
							className="line-through"
							currency={offer.currency}
						/>
					</s>
				) : null}
				<CurrencyAmount amount={offer.price} currency={offer.currency} />
				{offer.stock
					? ` · ${t("{count} of {total} left", { count: formatNumber(offer.stock.remaining), total: formatNumber(offer.stock.total) })}`
					: null}
				{offer.endsAt ? (
					<>
						{" · ends in "}
						<TimeLeft
							doneLabel="a moment"
							onDone={onExpire}
							serverNow={serverNow}
							to={offer.endsAt}
						/>
					</>
				) : null}
			</span>
		</span>
	);
}

/**
 * Supply Store today: the deals on sale now from `GET /api/commerce/supply`
 * (SupplyPage), through the store's own `useSupplyPage` hook and
 * `SUPPLY_PAGE_KEY`, so the store page and this widget share one cache.
 * Countdowns run on the server's clock (`now`) and refetch when one ends.
 */
export function SupplyWidget() {
	const t = useT();
	const store = useSupplyPage();
	// Typed as always there (the hook's `initialData` overload), but nothing
	// is there until the first read answers.
	const data = store.data as SupplyPage | undefined;
	const deals = data ? todaysDeals(data.offers) : [];
	let body: ReactNode;
	if (firstLoad(store)) {
		body = <WidgetLoading rows={3} />;
	} else if (!data) {
		body = (
			<WidgetFailed queries={[store]}>
				{t("Could not load the deals.")}
			</WidgetFailed>
		);
	} else if (deals.length === 0) {
		body = (
			<WidgetEmpty>{t("No deals in the Supply Store right now.")}</WidgetEmpty>
		);
	} else {
		body = (
			<ul>
				{deals.map((offer) => (
					<DealRow
						key={offer.id}
						offer={offer}
						onExpire={() => store.refetch()}
						serverNow={data.now}
					/>
				))}
			</ul>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href="/supply">{t("Store")}</WidgetLink>}
			title={t(HOME_WIDGET_TITLES.supply)}
		>
			{body}
		</WidgetCard>
	);
}
