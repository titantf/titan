"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { ArrowDownLeftIcon, ArrowUpRightIcon, HashIcon } from "lucide-react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { ViewerDate } from "@/components/core/viewer-date";
import { Highlight } from "@/components/site/highlight";
import { TodoMark } from "@/components/site/section-count";
import { useShownZone } from "@/hooks/use-viewer-zone";

import { CancelWithdrawalButton } from "./cancel-withdrawal";
import { describeOrder, type OrderLine } from "./format";
import { OrderStatusBadge } from "./item-visuals";
import type { ExchangeOrder } from "./types";
import { ItemStrip } from "./withdraw/item-strip";
import { TradeOfferLink } from "./withdraw/order-status";

/** The month in the time zone from Settings, as the dates below it (#6161). */
const monthKey = (iso: string, zone: string) =>
	new Date(iso).toLocaleDateString("en-US", {
		month: "long",
		timeZone: zone,
		year: "numeric",
	});

/** history.php transaction list, grouped by month. */
export function OrderList({
	orders,
	grouped = true,
	words = [],
}: {
	orders: ExchangeOrder[];
	grouped?: boolean;
	/** Searched words to mark in the type and number. */
	words?: readonly string[];
}) {
	const zone = useShownZone();
	const groups = new Map<string, ExchangeOrder[]>();
	for (const o of orders) {
		const key = grouped ? monthKey(o.date, zone) : "";
		groups.set(key, [...(groups.get(key) ?? []), o]);
	}
	return (
		<div className="space-y-4">
			{[...groups].map(([month, list]) => (
				<div className="space-y-1.5" key={month || "all"}>
					{month ? (
						<p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
							{month}
						</p>
					) : null}
					<div className="rounded-xl bg-card p-1.5">
						{list.map((o) => (
							<OrderRow key={o.id} order={o} words={words} />
						))}
					</div>
				</div>
			))}
		</div>
	);
}

/** "+[gem] 1,000" for a site currency, "-2 Refined Metal" for goods. */
function LineText({ line }: { line: OrderLine }) {
	return "currency" in line ? (
		<CurrencyAmount
			amount={line.amount}
			currency={line.currency}
			sign={line.sign}
		/>
	) : (
		`${line.sign}${line.label}`
	);
}

function OrderRow({
	order,
	words,
}: {
	order: ExchangeOrder;
	words: readonly string[];
}) {
	const { get, give } = describeOrder(order);
	const incoming = order.type === "Buy Gems" || order.type === "Buy Credits";
	return (
		<div className="flex items-center gap-3 rounded-lg px-2.5 py-2.5 hover:bg-tint">
			<div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tint">
				{incoming ? (
					<ArrowDownLeftIcon className="size-4" />
				) : (
					<ArrowUpRightIcon className="size-4" />
				)}
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-2">
					<p className="font-medium text-sm">
						<Highlight text={order.type} words={words} />
					</p>
					<OrderStatusBadge status={order.status} />
					<TodoMark id={order.id} kinds={["item-offer"]} />
				</div>
				<p className="text-muted-foreground text-xs">
					<ViewerDate at={order.date} format="time" />
					{order.invoice ? (
						<>
							{" · "}
							<Highlight text={`#${order.invoice}`} words={words} />
						</>
					) : null}
				</p>
				{order.note ? (
					<p className="text-muted-foreground text-xs">{order.note}</p>
				) : null}
				{order.delivery?.reason ? (
					<p className="text-muted-foreground text-xs">
						{order.delivery.reason}
					</p>
				) : null}
				{order.items?.length ? (
					<ItemStrip className="mt-1.5" items={order.items} />
				) : null}
				<TradeOfferLink className="mt-1.5" order={order} size="xs" />
			</div>
			<div className="text-right">
				<p className="font-medium text-sm tabular-nums">
					<LineText line={get} />
				</p>
				{give ? (
					<p className="text-muted-foreground text-xs tabular-nums">
						<LineText line={give} />
					</p>
				) : null}
				{order.cancellable ? (
					<div className="mt-1">
						<CancelWithdrawalButton orderId={order.id} />
					</div>
				) : null}
			</div>
			<Tooltip>
				<TooltipTrigger
					render={
						<span className="hidden text-muted-foreground sm:inline-flex">
							<HashIcon className="size-3.5" />
						</span>
					}
				/>
				<TooltipContent className="max-w-xs break-all text-[10px]">
					{order.txHash}
				</TooltipContent>
			</Tooltip>
		</div>
	);
}
