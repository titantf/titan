"use client";

import { Button } from "@hype/ui/components/button";
import { CardContent } from "@hype/ui/components/card";
import { Spinner } from "@hype/ui/components/spinner";
import { CheckCircle2Icon, HourglassIcon, PauseCircleIcon } from "lucide-react";

import { useNow } from "@/hooks/use-now";
import { countLabel, formatClock } from "@/lib/format";

import type { KeyOrder } from "../types";
import { KeyCard } from "./key-card";
import type { IntakeState } from "./view";
import { processingState } from "./view";

const UNAVAILABLE: Record<
	Exclude<IntakeState, "open">,
	{ message: string; title: string }
> = {
	lifetime: {
		message:
			"You already have lifetime Titan Plus, so there is nothing to pay for. Thank you for your support!",
		title: "Lifetime Titan Plus",
	},
	offline: {
		message:
			"The trade bot is offline right now. Please try again later and do not send keys until this page shows your order code.",
		title: "Key payments are temporarily unavailable",
	},
	paused: {
		message:
			"Paying with keys is paused. Do not send keys to any account until this page shows a new order.",
		title: "Key payments are paused",
	},
};

/** No new order can be started (lifetime Titan+, bot offline or paused). */
export function Unavailable({
	intake,
}: {
	intake: Exclude<IntakeState, "open">;
}) {
	const { message, title } = UNAVAILABLE[intake];
	return (
		<KeyCard
			description={message}
			icon={<PauseCircleIcon className="size-4" />}
			title={title}
		/>
	);
}

/** The offer has a Steam trade hold: staff review it by hand. */
export function HeldOrder({ order }: { order: KeyOrder }) {
	return (
		<KeyCard
			description={
				<>
					Your trade offer for {countLabel(order.keysRequired, "key")} (
					{order.code}) has a Steam trade hold, so staff review it by hand. Do
					not send another offer. Titan Plus is activated once Steam completes
					the trade; if it is declined, your keys stay with you.
				</>
			}
			icon={<HourglassIcon className="size-4" />}
			title="Your offer is on hold for manual review"
		>
			{order.lastDecline ? (
				<CardContent>
					<p className="text-muted-foreground text-sm">
						{order.lastDecline.message}
					</p>
				</CardContent>
			) : null}
		</KeyCard>
	);
}

/** The bot accepted the offer and waits for Steam to complete the trade. */
export function ProcessingOrder({ order }: { order: KeyOrder }) {
	const now = useNow();
	const since = order.acceptedAt ? now - Date.parse(order.acceptedAt) : 0;
	if (processingState(order, now) === "slow") {
		return (
			<KeyCard
				description={
					<>
						Steam has not completed the trade for your offer of{" "}
						{countLabel(order.keysRequired, "key")} yet (for example because of
						a trade hold or a Steam outage). You do not need to do anything;
						this page updates by itself. If it stays like this, contact support
						with your order code <span className="font-mono">{order.code}</span>
						{order.tradeOfferId ? (
							<>
								{" "}
								and trade offer{" "}
								<span className="font-mono">{order.tradeOfferId}</span>
							</>
						) : null}
						.
					</>
				}
				icon={<HourglassIcon className="size-4" />}
				title="This is taking longer than expected"
			/>
		);
	}
	return (
		<KeyCard
			description={
				<>
					Your offer of {countLabel(order.keysRequired, "key")} ({order.code})
					is being completed on Steam; Titan Plus is activated right after. This
					usually takes less than a minute ({formatClock(since)} so far).
				</>
			}
			icon={<Spinner />}
			title="Offer received — completing the trade"
		/>
	);
}

/** Titan+ was granted for the order. */
export function FulfilledOrder({
	order,
	onDone,
}: {
	onDone: () => void;
	order: KeyOrder;
}) {
	return (
		<KeyCard
			description={
				<>
					We received {countLabel(order.keysRequired, "key")} for{" "}
					{countLabel(order.months, "month")}
					{order.bonusMonth
						? " + 1 bonus month for your first subscription"
						: ""}
					.
					{order.plusUntil
						? ` Your subscription now runs until ${new Date(order.plusUntil).toLocaleDateString(undefined, { dateStyle: "long" })}.`
						: ""}
				</>
			}
			footer={
				<Button onClick={onDone} variant="outline">
					Done
				</Button>
			}
			icon={<CheckCircle2Icon className="size-5 text-success" />}
			title="Titan Plus activated"
		/>
	);
}
