"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { useMutation } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import {
	isAdultGateClosed,
	withAdultCheck,
} from "@/components/age/adult-check";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { Credits, Num } from "@/components/core/num";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { formatUsd } from "../format";
import { useAttemptKeys, useInvalidateCommerce } from "../hooks";
import type { CommerceMeta, ExchangeOrder, ExchangeOverview } from "../types";
import { toastError } from "../use-api-error";

const MAX = 1_000_000;

/** A whole-number amount field: `n` is 0 until the text is a valid amount. */
export function useAmount(max: number) {
	const [raw, setRaw] = useState("");
	const n = Math.floor(Number(raw));
	const valid = Number.isFinite(n) && n > 0 && n <= max;
	return { n: valid ? n : 0, raw, setRaw, valid };
}

/** "You give → You get" under an amount field. */
export function ConvertRow({
	input,
	give,
	get,
}: {
	input: ReactNode;
	give: string;
	get: string;
}) {
	return (
		<div className="space-y-2">
			{input}
			<div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg bg-tint p-3 text-sm">
				<div>
					<p className="text-muted-foreground text-xs">You give</p>
					<p className="tabular-nums">{give}</p>
				</div>
				<ArrowRightIcon
					aria-hidden="true"
					className="size-4 text-muted-foreground"
				/>
				<div className="text-right">
					<p className="text-muted-foreground text-xs">You get</p>
					<p className="font-semibold tabular-nums">{get}</p>
				</div>
			</div>
		</div>
	);
}

function SuccessNote({
	order,
	label,
}: {
	order: ExchangeOrder;
	label: string;
}) {
	return (
		<div className="rounded-lg bg-tint p-3 text-sm" role="status">
			<p className="font-medium">{label}</p>
			<p className="mt-1 break-all text-muted-foreground text-xs">
				Reference {order.txHash}
			</p>
		</div>
	);
}

export function SellCard({ gems, meta }: { gems: number; meta: CommerceMeta }) {
	const amount = useAmount(Math.min(MAX, gems));
	const attempts = useAttemptKeys();
	const [done, setDone] = useState<ExchangeOrder | null>(null);
	const invalidate = useInvalidateCommerce();
	const sell = useMutation({
		mutationFn: () =>
			api.post<{ order: ExchangeOrder; creditsCents: number }>(
				"/api/commerce/exchange/sell",
				{ gems: amount.n },
				{ idempotencyKey: attempts.keyFor(`sell:${amount.n}`) }
			),
		onError: (e) => {
			attempts.settle(`sell:${amount.n}`, e);
			toastError(e);
		},
		onSuccess: async (res) => {
			toast.success(
				`Converted into ${formatCredits(res.creditsCents, { unit: true })}`,
				{
					description: "Reconnect to your current server for changes to apply.",
					icon: creditsToastIcon,
				}
			);
			setDone(res.order);
			attempts.done(`sell:${amount.n}`);
			amount.setRaw("");
			await invalidate();
		},
	});
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Convert gems to credits</CardTitle>
				<CardDescription>
					1 gem = <Credits cents={meta.sellGemCreditCents} unit />. There are no
					fees. The gems leave your balance and the credits arrive at once.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<ConvertRow
					get={formatCredits(amount.n * meta.sellGemCreditCents, {
						unit: true,
					})}
					give={`${formatNumber(amount.n)} gems`}
					input={
						<Input
							aria-label="Gems"
							inputMode="numeric"
							onChange={(e) => amount.setRaw(e.target.value)}
							placeholder="Gems"
							type="number"
							value={amount.raw}
						/>
					}
				/>
				<p className="text-muted-foreground text-xs tabular-nums">
					Balance: <Num value={gems} /> gems
				</p>
				{done ? <SuccessNote label="Converted" order={done} /> : null}
			</CardContent>
			<CardFooter>
				<Button
					disabled={!amount.valid || sell.isPending}
					onClick={() => sell.mutate()}
				>
					{gems < 1 ? "Not enough gems" : "Convert"}
				</Button>
			</CardFooter>
		</Card>
	);
}

export function WithdrawCard({
	data,
	meta,
}: {
	data: ExchangeOverview;
	meta: CommerceMeta;
}) {
	const per = meta.withdrawGemsPerRefined;
	const max = Math.min(
		MAX,
		Math.floor(data.wallets.gems / per),
		data.stock.refined.quantity
	);
	const amount = useAmount(max);
	const attempts = useAttemptKeys();
	const [done, setDone] = useState<ExchangeOrder | null>(null);
	const invalidate = useInvalidateCommerce();
	const withdraw = useMutation({
		mutationFn: () =>
			api.post<{ order: ExchangeOrder }>(
				"/api/commerce/exchange/withdraw",
				{ refined: amount.n },
				{ idempotencyKey: attempts.keyFor(`withdraw:${amount.n}`) }
			),
		onError: (e) => {
			attempts.settle(`withdraw:${amount.n}`, e);
			toastError(e);
		},
		onSuccess: async (res) => {
			toast.success(
				"Order placed. You'll receive a trade offer within 24 hours."
			);
			setDone(res.order);
			attempts.done(`withdraw:${amount.n}`);
			amount.setRaw("");
			await invalidate();
		},
	});
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Withdraw gems as TF2 Refined Metal</CardTitle>
				<CardDescription>
					<Num value={per} /> gems = 1 Refined (a 100 gem fee per refined is
					included). The gems leave your balance when you place the order. There
					are <Num value={data.pendingQueue} /> orders in the queue; staff
					deliver by Steam trade offer within 24 hours.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<ConvertRow
					get={`${formatNumber(amount.n)} Refined`}
					give={`${formatNumber(amount.n * per)} gems`}
					input={
						<Input
							aria-label="Refined metal"
							inputMode="numeric"
							onChange={(e) => amount.setRaw(e.target.value)}
							placeholder="Refined metal"
							type="number"
							value={amount.raw}
						/>
					}
				/>
				<p className="text-muted-foreground text-xs tabular-nums">
					Stock: <Num value={data.stock.refined.quantity} /> refined. You can
					withdraw up to <Num value={Math.max(0, max)} />.
				</p>
				{done ? (
					<SuccessNote
						label="Order placed. It is in your pending orders."
						order={done}
					/>
				) : null}
			</CardContent>
			<CardFooter className="gap-2">
				<Button
					disabled={!(amount.valid && data.hasTradeUrl) || withdraw.isPending}
					onClick={() => withdraw.mutate()}
				>
					{data.wallets.gems < per ? "Not enough gems" : "Withdraw"}
				</Button>
				<Button
					nativeButton={false}
					render={<Link href="/orders" />}
					variant="outline"
				>
					My orders
				</Button>
			</CardFooter>
		</Card>
	);
}

export function Tf2Card({
	data,
	enabled,
}: {
	data: ExchangeOverview;
	enabled: boolean;
}) {
	const [kind, setKind] = useState<"key" | "refined">("key");
	const stock = data.stock[kind];
	const amount = useAmount(Math.min(MAX, stock.quantity));
	// Retrying the same order reuses its checkout instead of creating another.
	const attempts = useAttemptKeys();
	const checkout = useMutation({
		// Card payments are 18+: asks once when the account has no 18+ answer.
		mutationFn: () =>
			withAdultCheck(() =>
				api.post<{ url: string }>(
					"/api/commerce/exchange/tf2",
					{ quantity: amount.n, type: kind },
					{ idempotencyKey: attempts.keyFor(`tf2:${kind}:${amount.n}`) }
				)
			),
		onError: (e) => {
			if (isAdultGateClosed(e)) {
				return;
			}
			attempts.settle(`tf2:${kind}:${amount.n}`, e);
			toastError(e);
		},
		onSuccess: (res) => {
			window.location.assign(res.url);
		},
	});
	const label = kind === "key" ? "Keys" : "Refined Metal";
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Buy TF2 {label}</CardTitle>
				<CardDescription>
					Pay by card; delivery via Steam trade offer within 24 hours. Payment
					fees are covered by us.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				<Tabs
					onValueChange={(v) => setKind(v as "key" | "refined")}
					value={kind}
				>
					<TabsList>
						<TabsTrigger value="key">Keys</TabsTrigger>
						<TabsTrigger value="refined">Refined Metal</TabsTrigger>
					</TabsList>
				</Tabs>
				<ConvertRow
					get={`${formatNumber(amount.n)} ${label}`}
					give={formatUsd(amount.n * stock.priceCents)}
					input={
						<Input
							aria-label={label}
							inputMode="numeric"
							onChange={(e) => amount.setRaw(e.target.value)}
							placeholder={label}
							type="number"
							value={amount.raw}
						/>
					}
				/>
				<p className="text-muted-foreground text-xs tabular-nums">
					{stock.priceCents ? `${formatUsd(stock.priceCents)} each. ` : ""}
					Stock: <Num value={stock.quantity} />
				</p>
			</CardContent>
			<CardFooter>
				<Button
					disabled={
						!(
							enabled &&
							amount.valid &&
							data.hasTradeUrl &&
							stock.priceCents
						) || checkout.isPending
					}
					onClick={() => checkout.mutate()}
				>
					{enabled
						? `Pay ${formatUsd(amount.n * stock.priceCents)}`
						: "Unavailable right now"}
				</Button>
			</CardFooter>
		</Card>
	);
}
