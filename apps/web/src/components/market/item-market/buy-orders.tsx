"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

import { BlockBody } from "./block-state";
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
	return (
		<div className="mx-2 mb-1 flex items-center gap-3 rounded-xl bg-brand/15 px-3 py-2.5 text-sm">
			<p className="min-w-0 flex-1">
				<span className="font-semibold">Your order:</span>{" "}
				{countLabel(order.remaining, "item")} at{" "}
				<span className="inline-flex items-center gap-1 align-bottom font-semibold tabular-nums">
					<CreditsIcon className="size-3.5" />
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
				confirmLabel="Cancel order"
				description={`${formatCredits(order.held, { unit: true })} held by this order returns to your balance.`}
				destructive
				disabled={pending}
				onConfirm={() => onCancel(order)}
				title="Cancel this buy order?"
			>
				<XIcon data-icon="inline-start" />
				Cancel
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
}: {
	book: Block<BuyOrderBook>;
	mine?: BuyOrder | null;
	signedIn: boolean;
	/** Opens the "Place a buy order" dialog (signed in, no open order here). */
	onPlace?: () => void;
	onCancel: (order: BuyOrder) => void;
	pending?: boolean;
}) {
	const wanted = book.data?.wanted ?? 0;
	return (
		<Panel
			action={
				onPlace ? (
					<Button onClick={onPlace} size="sm" variant="outline">
						Place buy order
					</Button>
				) : null
			}
			aside={wanted > 0 ? `${countLabel(wanted, "item")} wanted` : undefined}
			id="buy-orders"
			title="Buy orders"
		>
			{mine ? (
				<MyOrder onCancel={onCancel} order={mine} pending={pending} />
			) : null}
			<BlockBody block={book} what="the buy orders">
				{({ levels }) => {
					const peak = Math.max(1, ...levels.map((l) => l.quantity));
					return levels.length === 0 ? (
						<p className="px-4 py-8 text-center text-muted-foreground text-sm">
							No buy orders. Place one and the item is yours as soon as someone
							sells at your price.
						</p>
					) : (
						<table className="w-full text-sm">
							<thead className="text-left text-muted-foreground text-xs">
								<tr>
									<th className="px-4 py-2 font-medium" scope="col">
										Price
									</th>
									<th className="px-4 py-2 text-right font-medium" scope="col">
										Wanted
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
												<CreditsIcon className="size-3.5 scale-100" />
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
			<div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2 text-muted-foreground text-xs">
				{signedIn ? (
					<Link
						className="underline-offset-2 hover:text-foreground hover:underline"
						href="/market/orders"
					>
						All your orders and held credits
					</Link>
				) : (
					<>
						<span>Sign in to place a buy order.</span>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href="/login"
						>
							Sign in
						</Link>
					</>
				)}
			</div>
		</Panel>
	);
}
