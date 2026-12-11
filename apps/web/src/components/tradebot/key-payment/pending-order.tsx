"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { CardContent } from "@hype/ui/components/card";
import {
	ExternalLinkIcon,
	PauseCircleIcon,
	TimerIcon,
	TriangleAlertIcon,
} from "lucide-react";

import { CopyButton } from "@/components/core/copy-button";
import { useNow } from "@/hooks/use-now";
import { countLabel, formatClock } from "@/lib/format";

import type { KeyOrder } from "../types";
import { KeyCard } from "./key-card";
import { declineTitle } from "./view";

/** Order open: the code, the steps to send the trade offer, and its countdown. */
export function PendingOrder({
	order,
	onCancel,
	cancelling,
	paused,
}: {
	cancelling: boolean;
	onCancel: () => void;
	order: KeyOrder;
	paused: boolean;
}) {
	const now = useNow();
	const left = new Date(order.expiresAt).getTime() - now;

	return (
		<KeyCard
			description="Waiting for your trade offer. This page updates automatically."
			footer={
				<>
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
						<ExternalLinkIcon />
						Open trade offer
					</Button>
					<Button disabled={cancelling} onClick={onCancel} variant="ghost">
						Cancel order
					</Button>
				</>
			}
			footerClassName="flex flex-wrap gap-2"
			title={
				<>
					Send {countLabel(order.keysRequired, "key")} for{" "}
					{countLabel(order.months, "month")} of Titan Plus
					<Badge variant="outline">
						<TimerIcon />
						{left > 0 ? formatClock(left) : "expiring"}
					</Badge>
				</>
			}
			titleClassName="flex flex-wrap items-center gap-2"
		>
			<CardContent className="space-y-4">
				<div>
					<p className="text-muted-foreground mb-1 text-xs tracking-wide uppercase">
						Your order code
					</p>
					<div className="bg-muted/40 flex items-center gap-2 rounded-lg border px-3 py-2">
						<span className="flex-1 font-mono text-lg font-semibold tracking-wider">
							{order.code}
						</span>
						<CopyButton label="Copy order code" value={order.code} />
					</div>
				</div>
				<ol className="list-decimal space-y-1 pl-5 text-sm">
					<li>Open the trade offer with our bot using the button below.</li>
					<li>
						Add exactly{" "}
						<strong>
							{countLabel(order.keysRequired, "Mann Co. Supply Crate Key")}
						</strong>{" "}
						from your TF2 inventory. Do not request any items.
					</li>
					<li>
						Paste <span className="font-mono">{order.code}</span> into the trade
						offer message and send it (confirm it in your Steam mobile app).
					</li>
				</ol>
				{paused ? (
					<Alert>
						<PauseCircleIcon />
						<AlertTitle>Key payments are paused</AlertTitle>
						<AlertDescription>
							Do not send an offer right now. You can cancel this order and
							create a new one once key payments are back.
						</AlertDescription>
					</Alert>
				) : null}
				{order.lastDecline ? (
					<Alert role="alert" variant="destructive">
						<TriangleAlertIcon />
						<AlertTitle>{declineTitle(order.lastDecline)}</AlertTitle>
						<AlertDescription>
							{order.lastDecline.message} You can send a corrected offer while
							this order is open.
						</AlertDescription>
					</Alert>
				) : null}
				<p className="text-muted-foreground text-xs">
					Only send offers to the bot linked here (SteamID {order.botSteamId}).
					Staff will never ask you for items in chat.
				</p>
			</CardContent>
		</KeyCard>
	);
}
