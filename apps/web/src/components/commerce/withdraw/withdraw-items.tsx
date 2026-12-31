"use client";

// Pick TF2 items for gems (#524): the shared item picker over what Titan Bot
// has free, and the picks beside it. On a phone the picks are a bottom
// drawer behind a bar that stays in reach.

import type {
	ItemDeliveryState,
	WithdrawStock,
} from "@hype/contracts/item-withdrawals";
import type { WithdrawalRequirementsResponse } from "@hype/contracts/withdrawal-requirements";
import { Empty, EmptyHeader, EmptyTitle } from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { useMemo, useState } from "react";

import { WinningsNote } from "@/components/arcade/winnings-note";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { FilterPill } from "@/components/items/picker/facet-select";
import { ItemPicker } from "@/components/items/picker/item-picker";
import { firstLoadError, QueryError } from "@/components/site/query-state";
import { useStoredValue } from "@/hooks/use-stored-value";

import type { ExchangeOrder, ExchangeOverview } from "../types";
import {
	deliveryBlock,
	openMetalOrders,
	shownItemOrders,
	withdrawPickerItem,
} from "./model";
import { ItemOrderCard, MetalOrderCard } from "./order-status";
import { BlockNotice, ExactGems } from "./picks-panel";
import { useItemOrders, useWithdrawItems } from "./use-withdraw-items";
import { useWithdrawal, type Withdrawal } from "./use-withdrawal";
import {
	ConfirmOrder,
	OrderAction,
	PicksBar,
	PicksCard,
	PicksSheet,
} from "./withdrawal-picks";

const AFFORDABLE_KEY = "titan.withdraw.affordable";
const NO_ORDERS: readonly ExchangeOrder[] = [];
/** Nothing for "off": the notice beside the items says it, once. */
const BOT_STATE = {
	off: null,
	offline: { dot: "bg-muted-foreground", text: "Bot offline" },
	open: { dot: "bg-success", text: "Bot online" },
} as const satisfies Record<
	ItemDeliveryState,
	{ dot: string; text: string } | null
>;

/** One of the two gem amounts: what it is for, then how many. */
function GemPart({ label, value }: { label: string; value: number }) {
	return (
		<span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-tint px-2.5 text-sm">
			<span className="text-muted-foreground">{label}</span>
			<ExactGems className="font-semibold" value={value} />
		</span>
	);
}

function Heading({
	delivery,
	wallets: { gems, gemsWithdrawable },
}: {
	/** Undefined while it loads. */
	delivery: ItemDeliveryState | undefined;
	wallets: ExchangeOverview["wallets"];
}) {
	const state = delivery ? BOT_STATE[delivery] : null;
	return (
		<header className="space-y-1">
			<div className="flex flex-wrap items-center gap-2">
				{state ? (
					<span
						className="inline-flex h-7 items-center gap-1.5 rounded-full bg-tint px-2.5 text-sm"
						data-bot-status={delivery}
					>
						<span
							aria-hidden="true"
							className={cn("size-2 rounded-full", state.dot)}
						/>
						{state.text}
					</span>
				) : null}
				<GemPart label="Can withdraw" value={gemsWithdrawable} />
				<GemPart label="Spend here only" value={gems - gemsWithdrawable} />
			</div>
			<p className="text-muted-foreground text-sm">
				Everything Titan Bot can give, Refined Metal and keys too. It comes to
				you as a Steam trade offer.
			</p>
			<p className="text-muted-foreground text-sm">
				Gems you bought with TF2 items or earned by playing on our servers can
				be withdrawn. All others, like gems bought by card or from another
				player, are for spending here.
			</p>
			<WinningsNote />
		</header>
	);
}

/** Item orders and the metal staff still send, above everything else. */
function PlacedOrders({
	className,
	items,
	metal,
}: {
	className?: string;
	items: readonly ExchangeOrder[];
	metal: readonly ExchangeOrder[];
}) {
	return (
		<section
			aria-label="Your orders"
			className={cn("min-w-0 space-y-3", className)}
		>
			{items.map((order) => (
				<ItemOrderCard key={order.id} order={order} />
			))}
			{metal.map((order) => (
				<MetalOrderCard key={order.id} order={order} />
			))}
		</section>
	);
}

/** "Only what I can afford", kept for the next visit. */
function useAffordable(): [boolean, (on: boolean) => void] {
	const [stored, setStored] = useStoredValue(AFFORDABLE_KEY);
	return [stored === "1", (on) => setStored(on ? "1" : null)];
}

function emptyText(stock: WithdrawStock): string {
	if (!stock.readable) {
		return "The bot's items can't be read right now.";
	}
	return stock.items.length > 0
		? "Nothing here fits your gems."
		: "Titan Bot has no items to give right now.";
}

/** What the bot has free. A tap adds one, the chip on a tile takes one out. */
function StockPicker({
	gems,
	withdrawal: { actions, picks, query, stock, tap },
}: {
	gems: number;
	withdrawal: Withdrawal;
}) {
	const [affordable, setAffordable] = useAffordable();
	const items = useMemo(
		() =>
			query.data?.items
				.filter((item) => !affordable || item.gems <= gems || picks[item.key])
				.map(withdrawPickerItem),
		[affordable, gems, picks, query.data]
	);
	return (
		<ItemPicker
			empty={
				<Empty className="bg-card">
					<EmptyHeader>
						<EmptyTitle>{emptyText(stock)}</EmptyTitle>
					</EmptyHeader>
				</Empty>
			}
			error={query.error}
			errorTitle="Couldn't load the items"
			items={items}
			loading={query.isPending}
			meta={(item) => (
				<CurrencyAmount amount={item.stock.gems} currency="gems" />
			)}
			onRetry={() => query.refetch()}
			onToggle={(item) => tap(item.stock)}
			picked={Object.keys(picks)}
			remember="withdraw"
			steps={{
				countOf: (item) => picks[item.id] ?? 0,
				onTakeOne: (item) => actions.onRemove(item.id),
			}}
			toolbar={
				<div className="text-xs">
					<FilterPill on={affordable} onChange={setAffordable}>
						Only what I can afford
					</FilterPill>
				</div>
			}
		/>
	);
}

export function WithdrawItems({
	data,
	requirements,
}: {
	data: ExchangeOverview;
	requirements: WithdrawalRequirementsResponse | undefined;
}) {
	const withdrawal = useWithdrawal(data, requirements);
	const { block, count, picks, query, stock, total } = withdrawal;
	const { gemsWithdrawable: gems } = data.wallets;
	const ordersQuery = useItemOrders();
	const orders = ordersQuery.data?.items ?? NO_ORDERS;
	const ordersFailed = firstLoadError(ordersQuery);
	const itemOrders = shownItemOrders(orders, Date.now());
	const metalOrders = openMetalOrders(orders);
	const hasOrders = itemOrders.length + metalOrders.length > 0;
	const [confirming, setConfirming] = useState(false);
	const [sheetOpen, setSheetOpen] = useState(false);
	const order = useWithdrawItems(() => {
		withdrawal.setPicks({});
		setSheetOpen(false);
	});
	const closed = query.data ? deliveryBlock(stock) : null;
	// Not open for anyone: the notice stands alone, nothing can be ordered.
	const notOpen = stock.delivery === "off";
	// Closed for everyone, or picks that are gone: said above the items too.
	const notice = closed ?? (query.data && block?.fix === "trim" ? block : null);
	const askToOrder = () => {
		setSheetOpen(false);
		setConfirming(true);
	};
	const action = notOpen ? null : (
		<OrderAction
			busy={order.isPending}
			onOrder={askToOrder}
			withdrawal={withdrawal}
		/>
	);
	return (
		<div className="space-y-4">
			<Heading delivery={query.data?.delivery} wallets={data.wallets} />
			<div className="grid items-start gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1fr)_21.5rem] lg:grid-rows-[auto_1fr]">
				{hasOrders ? (
					<PlacedOrders
						className="lg:col-start-2 lg:row-start-1"
						items={itemOrders}
						metal={metalOrders}
					/>
				) : null}
				{ordersFailed ? (
					<div className="lg:col-start-2 lg:row-start-1">
						<QueryError
							error={ordersFailed}
							onRetry={() => ordersQuery.refetch()}
							title="Couldn't load your orders"
						/>
					</div>
				) : null}
				<div className="min-w-0 space-y-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
					{notice ? (
						<BlockNotice
							block={notice}
							className="lg:hidden"
							onTrim={withdrawal.trim}
						/>
					) : null}
					<StockPicker gems={gems} withdrawal={withdrawal} />
					<PicksBar
						busy={order.isPending}
						onOpen={() => setSheetOpen(true)}
						onOrder={askToOrder}
						open={sheetOpen}
						withdrawal={withdrawal}
					/>
				</div>
				<aside
					className={cn(
						"hidden max-h-[calc(100dvh-var(--page-top)-1rem)] min-h-0 flex-col gap-3 lg:sticky lg:top-(--page-top) lg:col-start-2 lg:row-end-3 lg:flex",
						hasOrders || ordersFailed ? "lg:row-start-2" : "lg:row-start-1"
					)}
				>
					{notOpen && closed ? (
						<BlockNotice block={closed} onTrim={withdrawal.trim} />
					) : null}
					{notOpen && count === 0 ? null : (
						<PicksCard action={action} gems={gems} withdrawal={withdrawal} />
					)}
				</aside>
			</div>
			<PicksSheet
				action={action}
				gems={gems}
				onOpenChange={setSheetOpen}
				open={sheetOpen}
				withdrawal={withdrawal}
			/>
			<ConfirmOrder
				gems={gems}
				onConfirm={() => order.mutate({ picks, total })}
				onOpenChange={setConfirming}
				open={confirming && count > 0 && !block}
				withdrawal={withdrawal}
			/>
		</div>
	);
}
