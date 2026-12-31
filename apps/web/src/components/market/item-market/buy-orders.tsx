"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits, Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import { countLabel, formatNumber } from "@/lib/format";
import { BlockBody } from "./block-state";
import { wantedNote } from "./market-stats";
import { Panel } from "./panel";
import type { Block, BuyOrder, BuyOrderBook } from "./types";

/** The viewer's own open order: what it holds, and Cancel. */
function MyOrder({
	order,
	pending,
	onCancel,
}: {
	order: BuyOrder;
	pending: boolean;
	onCancel: (order: BuyOrder) => void;
}) {
	const t = useT();
	return (
		<div className="mx-2 mb-1 flex items-center gap-3 rounded-xl bg-brand/15 px-3 py-2.5 text-sm">
			<p className="min-w-0 flex-1">
				<span className="font-semibold">Your order:</span>{" "}
				{countLabel(order.remaining, "item")} at{" "}
				<span className="inline-flex items-center gap-1 align-bottom font-semibold tabular-nums">
					<Credits cents={order.price} />
				</span>
				<span className="block text-muted-foreground text-xs">
					<Credits cents={order.held} /> is held.{" "}
					{order.filled > 0
						? `${formatNumber(order.filled)} bought so far. `
						: ""}
					<RelativeTime date={order.expiresAt} prefix="Expires" withTitle />.
				</span>
			</p>
			<ConfirmButton
				busy={pending}
				confirmLabel={t("Cancel order")}
				description={
					<>
						<CurrencyAmount amount={order.held} currency="credits" /> held by
						this order returns to your balance.
					</>
				}
				destructive
				onConfirm={() => onCancel(order)}
				title={t("Cancel this buy order?")}
			>
				<XIcon data-icon="inline-start" />
				{t("Cancel")}
			</ConfirmButton>
		</div>
	);
}

/**
 * The buy orders of the item: how many items players want, and at what
 * price. The bar behind each row is its share of the largest row. The
 * viewer's own order sits on top with what it holds and a cancel button.
 */
export function BuyOrders({
	book,
	mine,
	signedIn,
	onPlace,
	onCancel,
	pending = false,
	stopped = false,
}: {
	book: Block<BuyOrderBook>;
	mine?: BuyOrder | null;
	signedIn: boolean;
	/** Opens the "Place a buy order" dialog (signed in, no open order here). */
	onPlace?: () => void;
	onCancel: (order: BuyOrder) => void;
	pending?: boolean;
	/** The item can't be sold any more: nobody is asked to place an order. */
	stopped?: boolean;
}) {
	const t = useT();
	const wanted = book.data?.wanted ?? 0;
	return (
		<Panel
			action={
				onPlace ? (
					<Button onClick={onPlace} size="sm" variant="outline">
						{t("Place buy order")}
					</Button>
				) : null
			}
			aside={wanted > 0 ? wantedNote(wanted, t) : undefined}
			id="buy-orders"
			title={t("Buy orders")}
		>
			{mine ? (
				<MyOrder onCancel={onCancel} order={mine} pending={pending} />
			) : null}
			<BlockBody block={book} title={t("Couldn't load the buy orders")}>
				{({ levels }) => {
					const peak = Math.max(1, ...levels.map((l) => l.quantity));
					return levels.length === 0 ? (
						<p className="px-4 py-8 text-center text-muted-foreground text-sm">
							{stopped
								? t("No buy orders.")
								: t(
										"No buy orders. Place one and the item is yours as soon as someone sells at your price."
									)}
						</p>
					) : (
						<table className="w-full text-sm">
							<thead className="text-left text-muted-foreground text-xs">
								<tr>
									<th className="px-4 py-2 font-medium" scope="col">
										{t("Price")}
									</th>
									<th className="px-4 py-2 text-right font-medium" scope="col">
										{t("Wanted")}
									</th>
								</tr>
							</thead>
							<tbody>
								{levels.map((level) => (
									<tr
										className="market-depth"
										key={level.price}
										style={
											{
												"--depth": `${(level.quantity / peak) * 100}%`,
											} as CSSProperties
										}
									>
										<td className="px-4 py-1.5 font-semibold tabular-nums">
											<span className="inline-flex items-center gap-1">
												<Credits cents={level.price} />
											</span>
										</td>
										<td className="px-4 py-1.5 text-right tabular-nums">
											<Num value={level.quantity} />
										</td>
									</tr>
								))}
							</tbody>
						</table>
					);
				}}
			</BlockBody>
			<div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-muted-foreground text-xs">
				{signedIn ? (
					<Link
						className={buttonVariants({ size: "sm", variant: "outline" })}
						href="/market/orders"
					>
						{t("All your orders and held credits")}
					</Link>
				) : null}
				{signedIn || stopped ? null : (
					<>
						<span>{t("Sign in to place a buy order.")}</span>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/login"
						>
							{t("Sign in")}
						</Link>
					</>
				)}
			</div>
		</Panel>
	);
}
