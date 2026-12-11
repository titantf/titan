"use client";

import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { ArrowDownLeftIcon, ArrowUpRightIcon, HashIcon } from "lucide-react";

import { Highlight } from "@/components/site/highlight";

import { describeOrder } from "./format";
import { OrderStatusBadge } from "./item-visuals";
import type { ExchangeOrder } from "./types";

const monthKey = (iso: string) =>
	new Date(iso).toLocaleDateString("en-US", { month: "long", year: "numeric" });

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
	const groups = new Map<string, ExchangeOrder[]>();
	for (const o of orders) {
		const key = grouped ? monthKey(o.date) : "";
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
				</div>
				<p className="text-muted-foreground text-xs">
					{new Date(order.date).toLocaleString("en-US", {
						dateStyle: "medium",
						timeStyle: "short",
					})}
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
			</div>
			<div className="text-right">
				<p className="font-medium text-sm tabular-nums">
					{get.sign}
					{get.label}
				</p>
				{give ? (
					<p className="text-muted-foreground text-xs tabular-nums">
						{give.sign}
						{give.label}
					</p>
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
