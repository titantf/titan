"use client";

// The Bank's Exchange page (#1734): one card for every exchange. A Steam
// trade that has started takes the card's place until it is over.

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";

import {
	lastOrderNotice,
	sendsFor,
} from "@/components/tradebot/panel/bot-offer-view";
import { DonateCard } from "@/components/tradebot/panel/donate-card";
import { OrderCard } from "@/components/tradebot/panel/order-card";
import { TradeHoldNotice } from "@/components/tradebot/panel/trade-hold";
import { isOpen } from "@/components/tradebot/panel/view";

import { AutoExchangeCard } from "../auto-exchange/auto-exchange-card";
import { LastOrder, WaitingOrder } from "../exchange/metal-desk";
import type { CommerceMeta, ExchangeOverview } from "../types";
import { GemPackCard } from "./gem-pack-card";
import { ItemsLink } from "./items-link";
import { NeedStrip } from "./need-strip";
import { ASSET_NAMES, DEFAULT_PAIR } from "./pairs";
import { choicesOf, worthText } from "./quote";
import { SwapAction } from "./swap-action";
import { SwapCard } from "./swap-card";
import { SwapDetails } from "./swap-details";
import { type Swap, useSwap } from "./use-swap";

/** The started trade: what to send, and how far it is. */
function OpenTrade({ swap }: { swap: Swap }) {
	const { setPair, trades } = swap;
	const { bot, config, desk, shown } = trades;
	const online = config?.mode === "bot" && config.botOnline;
	return (
		<div className="space-y-4">
			<NeedStrip done={shown?.status === "fulfilled"} swap={swap} />
			{desk?.order ? <WaitingOrder desk={desk} /> : null}
			{shown ? (
				<OrderCard
					asking={bot.askOffer.isPending}
					botSendsOffers={sendsFor(shown, config)}
					cancelling={bot.cancel.isPending}
					onAskOffer={() => bot.askOffer.mutate(shown.id)}
					onCancel={() => bot.cancel.mutate(shown.id)}
					onDone={() => bot.dismiss(shown.id)}
					onSendMyself={() => bot.sendMyself.mutate(shown.id)}
					order={shown}
					paused={!online}
					switching={bot.sendMyself.isPending}
				/>
			) : null}
			<Button onClick={() => setPair(DEFAULT_PAIR)} variant="ghost">
				Convert gems instead
			</Button>
		</div>
	);
}

/** What happened to the trade before, and what Steam would do to the next. */
function TradeNotices({ swap: { trades } }: { swap: Swap }) {
	const { bot, desk, terms } = trades;
	const closed = bot.order ? lastOrderNotice(bot.order) : null;
	return (
		<>
			{closed ? (
				<Alert>
					<TriangleAlertIcon />
					<AlertTitle>{closed.title}</AlertTitle>
					<AlertDescription>{closed.message}</AlertDescription>
				</Alert>
			) : null}
			{terms?.bot ? null : <LastOrder order={desk?.last ?? null} />}
			{terms?.bot && terms.open ? <TradeHoldNotice /> : null}
		</>
	);
}

/** An order that waits while the player looks at another exchange. */
function TradeLink({ swap: { setPair, trades } }: { swap: Swap }) {
	const { waitingPair } = trades;
	if (!waitingPair) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning/10 px-4 py-2.5 text-sm">
			<span>
				Your trade of {ASSET_NAMES[waitingPair.pay]} for{" "}
				{ASSET_NAMES[waitingPair.get]} is not finished.
			</span>
			<Button
				onClick={() => setPair(waitingPair)}
				size="sm"
				variant="secondary"
			>
				Show it
			</Button>
		</div>
	);
}

function Exchange({ data, swap }: { data: ExchangeOverview; swap: Swap }) {
	const { facts, firstTime, note, offered, pair, quote, raw } = swap;
	const trade = pair.kind === "trade";
	return (
		<div className="space-y-4">
			{trade ? <TradeNotices swap={swap} /> : <TradeLink swap={swap} />}
			<NeedStrip swap={swap} />
			{note ? (
				<div
					className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-tint px-4 py-2.5 text-sm"
					role="status"
				>
					<p>{note}</p>
					{swap.itemsAsked ? <ItemsLink /> : null}
				</div>
			) : null}
			<SwapCard
				balances={data.wallets}
				choices={choicesOf(pair, facts)}
				offered={offered}
				onPair={swap.setPair}
				onRaw={swap.setRaw}
				pair={pair}
				quote={quote}
				raw={raw}
				worth={(asset, amount) => worthText(asset, amount, facts)}
			>
				{(reasonId) => (
					<>
						{trade && !facts.trade ? null : (
							<SwapDetails
								facts={facts}
								firstTime={firstTime}
								pair={pair}
								quote={quote}
								way={swap.trades.way}
							/>
						)}
						<SwapAction
							hasTradeUrl={data.hasTradeUrl}
							key={`${pair.pay}-${pair.get}`}
							reasonId={reasonId}
							swap={swap}
						/>
					</>
				)}
			</SwapCard>
		</div>
	);
}

export function ExchangeTab({
	data,
	meta,
}: {
	data: ExchangeOverview;
	meta: CommerceMeta;
}) {
	const swap = useSwap(data, meta);
	const { config, desk, orderPair, shown } = swap.trades;
	if (swap.settling) {
		return <Skeleton className="h-96 w-full max-w-xl rounded-2xl" />;
	}
	// The bot also takes gifts; without it there is nobody to send them to.
	const gifts = config && (config.mode === "bot" || shown) ? config : null;
	return (
		<div
			className={cn(
				"grid grid-cols-1 gap-4 lg:items-start",
				gifts ? "lg:grid-cols-[minmax(0,36rem)_20rem]" : "max-w-xl"
			)}
		>
			<div className="space-y-4">
				{orderPair && swap.pair.kind === "trade" ? (
					<OpenTrade swap={swap} />
				) : (
					<Exchange data={data} swap={swap} />
				)}
				<AutoExchangeCard gems={data.wallets.gems} />
				<GemPackCard pack={meta.gemPack ?? null} />
			</div>
			{gifts ? (
				<DonateCard
					blocked={Boolean((shown && isOpen(shown)) || desk?.order)}
					online={gifts.mode === "bot" && gifts.botOnline}
					paused={gifts.ordersPaused}
					tradeUrl={gifts.tradeUrl}
				/>
			) : null}
		</div>
	);
}
