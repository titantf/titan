"use client";

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { CardContent } from "@hype/ui/components/card";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { countLabel } from "@/lib/format";
import type { KeyOrder, TradebotConfig } from "../types";
import { keysFor } from "../types";
import { KeyCard } from "./key-card";
import { closedNotice, monthsValid, planSavings } from "./view";

/** Plans plus a custom month count, and the "Pay N keys" button that opens an order. */
export function PlanPicker({
	config,
	creating,
	firstTimeOffer,
	notice,
	onCreate,
}: {
	config: TradebotConfig;
	creating: boolean;
	firstTimeOffer: boolean;
	notice: KeyOrder | null;
	onCreate: (months: number) => void;
}) {
	const [months, setMonths] = useState(config.plans[0]?.months ?? 1);
	const valid = monthsValid(config, months);
	const keys = valid ? keysFor(config, months) : 0;
	const closed = notice ? closedNotice(notice) : null;

	return (
		<KeyCard
			description="Send Mann Co. Supply Crate Keys to our trade bot — Titan Plus is activated automatically once the trade completes."
			footer={
				<Button disabled={!valid || creating} onClick={() => onCreate(months)}>
					{creating ? <Spinner /> : <KeyRoundIcon />}
					Pay {valid ? countLabel(keys, "key") : ""}
				</Button>
			}
			icon={<KeyRoundIcon className="size-4" />}
			title="Pay with TF2 keys"
		>
			<CardContent className="space-y-4">
				{closed ? (
					<Alert>
						<TriangleAlertIcon />
						<AlertTitle>{closed.title}</AlertTitle>
						<AlertDescription>{closed.message}</AlertDescription>
					</Alert>
				) : null}
				{firstTimeOffer ? (
					<p className="rounded-lg border border-dashed p-3 text-sm">
						First subscription? You get <strong>one extra month free</strong> on
						top of the months you pay for.
					</p>
				) : null}
				<div className="grid gap-2 sm:grid-cols-4">
					{config.plans.map((plan) => (
						<button
							className={cn(
								"rounded-lg border p-3 text-left transition-colors hover:bg-muted/50",
								months === plan.months && "border-foreground bg-muted/40"
							)}
							key={plan.months}
							onClick={() => setMonths(plan.months)}
							type="button"
						>
							<p className="font-semibold">
								{countLabel(plan.months, "month")}
							</p>
							<p className="text-muted-foreground text-sm">
								{countLabel(plan.keys, "key")}
							</p>
							{planSavings(config, plan) > 0 ? (
								<p className="mt-1 text-success text-xs">
									Save {countLabel(planSavings(config, plan), "key")}
								</p>
							) : null}
						</button>
					))}
				</div>
				<div className="flex flex-wrap items-center gap-2 text-sm">
					<label className="text-muted-foreground" htmlFor="key-months">
						Months
					</label>
					<Input
						className="w-20"
						id="key-months"
						max={config.maxMonths}
						min={1}
						onChange={(e) => setMonths(Number(e.target.value))}
						type="number"
						value={Number.isFinite(months) ? months : ""}
					/>
					<span className="text-muted-foreground">
						{valid
							? `= ${countLabel(keys, "key")}`
							: `1 – ${config.maxMonths} months`}
					</span>
				</div>
				<p className="text-muted-foreground text-xs">
					Only tradable Mann Co. Supply Crate Keys are accepted, in the exact
					amount. Your Steam account needs Steam Guard Mobile Authenticator
					(offers with trade holds are declined). Orders expire after{" "}
					{config.orderTtlMinutes} minutes.
				</p>
			</CardContent>
		</KeyCard>
	);
}
