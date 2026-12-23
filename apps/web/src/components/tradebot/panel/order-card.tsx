"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import {
	CheckIcon,
	ExternalLinkIcon,
	PauseCircleIcon,
	TimerIcon,
	TriangleAlertIcon,
} from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CopyButton } from "@/components/core/copy-button";
import { useNow } from "@/hooks/use-now";
import { formatClock, formatDate } from "@/lib/format";

import type { KeyOrder } from "../types";
import { ProductAmount } from "./product-amount";
import { TradeSides } from "./trade-sides";
import {
	declineTitle,
	isSlow,
	ORDER_STEPS,
	orderGives,
	orderText,
	steamItemsLabel,
	stepsDone,
} from "./view";

/** Waiting, checking, done: where the order is. */
function Steps({ order }: { order: KeyOrder }) {
	const done = stepsDone(order);
	return (
		<ol aria-label="Order status" className="grid grid-cols-3 gap-2">
			{ORDER_STEPS.map((step, index) => {
				const current = index === done;
				return (
					<li
						aria-current={current ? "step" : undefined}
						className="space-y-1.5"
						key={step}
					>
						<span
							className={cn(
								"block h-1.5 rounded-full bg-tint-strong",
								index < done && "bg-success",
								current && "bg-brand motion-safe:animate-pulse"
							)}
						/>
						<span
							className={cn(
								"flex items-start gap-1 text-xs",
								current ? "font-semibold" : "text-muted-foreground"
							)}
						>
							{index < done ? (
								<CheckIcon
									aria-hidden="true"
									className="mt-px size-3.5 shrink-0 text-success"
								/>
							) : null}
							{step}
						</span>
					</li>
				);
			})}
		</ol>
	);
}

/** The code, the exact items and what to do in the Steam window. */
function SendSteps({ order, paused }: { order: KeyOrder; paused: boolean }) {
	return (
		<>
			<div>
				<p className="mb-1 text-muted-foreground text-xs">Your order code</p>
				<div className="flex items-center gap-2 rounded-lg bg-tint px-3 py-2">
					<span className="flex-1 font-mono font-semibold text-lg tracking-wider">
						{order.code}
					</span>
					<CopyButton label="Copy order code" value={order.code} />
				</div>
			</div>
			<ol className="list-decimal space-y-1 pl-5 text-sm">
				<li>Open the Steam trade offer with the button below.</li>
				<li>
					Add exactly{" "}
					<strong>{steamItemsLabel(order.give, order.itemCount)}</strong> and
					ask for nothing back.
				</li>
				<li>
					Put <span className="font-mono">{order.code}</span> in the message,
					send the offer and confirm it in your Steam mobile app.
				</li>
			</ol>
			{paused ? (
				<Alert>
					<PauseCircleIcon />
					<AlertTitle>The bot is not taking trades right now</AlertTitle>
					<AlertDescription>
						Do not send an offer yet. If you already sent it, the bot answers it
						once it is back.
					</AlertDescription>
				</Alert>
			) : null}
			{order.lastDecline ? (
				<Alert role="alert" variant="destructive">
					<TriangleAlertIcon />
					<AlertTitle>{declineTitle(order.lastDecline)}</AlertTitle>
					<AlertDescription>
						{order.lastDecline.message} You can send a new offer while this
						order is open.
					</AlertDescription>
				</Alert>
			) : null}
			<p className="text-muted-foreground text-xs">
				Only send offers to the bot linked here (SteamID {order.botSteamId}).
				Staff never ask you for items in chat.
			</p>
		</>
	);
}

/** What was added, and until when Titan+ runs. */
function Receipt({ order }: { order: KeyOrder }) {
	return (
		<p className="text-sm">
			The bot received {orderGives(order)}.
			{order.bonusMonth
				? " Your first subscription comes with 1 extra month."
				: ""}
			{order.plusUntil
				? ` Titan+ now runs until ${formatDate(order.plusUntil)}.`
				: ""}
		</p>
	);
}

/** The player's order, live: what to send, what the bot does, what arrived. */
export function OrderCard({
	cancelling,
	onCancel,
	onDone,
	order,
	paused,
}: {
	cancelling: boolean;
	onCancel: () => void;
	onDone: () => void;
	order: KeyOrder;
	/** The bot takes no offers right now. */
	paused: boolean;
}) {
	const now = useNow();
	const waiting = order.status === "pending";
	const finished = order.status === "fulfilled";
	const left = Date.parse(order.expiresAt) - now;
	const { description, title } = orderText(order, now);
	const reference = isSlow(order, now) || order.status === "held";

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle className="flex flex-wrap items-center gap-2" role="status">
					{title}
					{waiting ? (
						<Badge variant="outline">
							<TimerIcon />
							{left > 0 ? formatClock(left) : "closing"}
						</Badge>
					) : null}
				</CardTitle>
				<CardDescription>{description}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				<Steps order={order} />
				<TradeSides
					count={order.itemCount}
					get={
						<ProductAmount
							months={order.months}
							payout={order.payout}
							product={order.product}
						/>
					}
					give={order.give}
					giveText={orderGives(order)}
					want={order.product}
				/>
				{waiting ? <SendSteps order={order} paused={paused} /> : null}
				{finished && !order.refundedAt ? <Receipt order={order} /> : null}
				{reference && !waiting && !finished ? (
					<p className="text-muted-foreground text-xs">
						Order {order.code}
						{order.tradeOfferId ? `, trade offer ${order.tradeOfferId}` : ""}
					</p>
				) : null}
			</CardContent>
			{waiting ? (
				<CardFooter className="flex flex-wrap gap-2">
					<Button
						nativeButton={false}
						render={
							<a
								href={order.tradeUrl}
								rel="noopener noreferrer"
								target="_blank"
							/>
						}
					>
						Open Steam trade offer
						<ExternalLinkIcon />
					</Button>
					<ConfirmButton
						confirmLabel="Cancel order"
						description="The order closes and nothing is added. If you already sent the offer, cancel it on Steam too."
						destructive
						disabled={cancelling}
						onConfirm={onCancel}
						size="default"
						title="Cancel this order?"
						variant="ghost"
					>
						Cancel order
					</ConfirmButton>
				</CardFooter>
			) : null}
			{finished ? (
				<CardFooter>
					<Button onClick={onDone} variant="outline">
						Start another trade
					</Button>
				</CardFooter>
			) : null}
		</Card>
	);
}
