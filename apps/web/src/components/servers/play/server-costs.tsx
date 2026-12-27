"use client";

import type { ServerCostsResponse } from "@hype/contracts/servers";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { HeartIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Flag } from "@/components/core/flag";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatMoney } from "@/lib/format";

type Source = ServerCostsResponse["bySource"][number]["source"];

export const SOURCE_LABEL: Record<Source, string> = {
	donations: "Donations",
	plus: "Titan+",
	shop: "Shop and gems",
	sponsors: "Sponsored servers",
};

const usd = (cents: number) => formatMoney(cents / 100, "USD");

const REGION_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "SG" → "Singapore"; "" or an unknown code → "". */
export function countryLabel(code: string): string {
	if (!code) {
		return "";
	}
	try {
		return REGION_NAMES.of(code.toUpperCase()) ?? "";
	} catch {
		return "";
	}
}

/** "2026-12" → "December 2026". */
export function monthLabel(month: string): string {
	const at = new Date(`${month}-01T00:00:00Z`);
	if (Number.isNaN(at.getTime())) {
		return "This month";
	}
	return at.toLocaleDateString("en-US", {
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	});
}

function RaisedPanel({ costs }: { costs: ServerCostsResponse }) {
	const percent = Math.round(costs.percent);
	const others = costs.otherCurrencies
		.map((o) => formatMoney(o.amountCents / 100, o.currency))
		.join(", ");
	return (
		<div className="flex flex-col gap-4 rounded-2xl bg-card p-5">
			<div>
				<p className="text-muted-foreground text-sm">Raised this month</p>
				<p
					className="mt-1 font-display font-extrabold text-3xl tabular-nums"
					data-testid="costs-raised"
				>
					{usd(costs.raisedCents)}
					<span className="ml-2 font-medium font-sans text-base text-muted-foreground">
						of {usd(costs.goalCents)}
					</span>
				</p>
			</div>
			<Progress
				aria-label="Raised against this month's server cost"
				value={Math.min(100, Math.max(0, costs.percent))}
			/>
			<p className="text-muted-foreground text-sm">
				{percent}% of what the game servers cost a month.
			</p>
			<dl className="grid grid-cols-2 gap-3 text-sm">
				<div className="rounded-xl bg-tint p-3">
					<dt className="text-muted-foreground text-xs">Monthly cost</dt>
					<dd className="mt-0.5 font-semibold tabular-nums">
						{usd(costs.forecastCents)}
					</dd>
				</div>
				<div className="rounded-xl bg-tint p-3">
					<dt className="text-muted-foreground text-xs">So far this month</dt>
					<dd className="mt-0.5 font-semibold tabular-nums">
						{usd(costs.costCents)}
					</dd>
				</div>
			</dl>
			<ul
				aria-label="Where the money came from"
				className="flex flex-wrap gap-2"
			>
				{costs.bySource.map((s) => (
					<li
						className="rounded-full bg-tint px-2.5 py-1 text-xs"
						key={s.source}
					>
						<span className="text-muted-foreground">
							{SOURCE_LABEL[s.source]}
						</span>{" "}
						<span className="font-medium tabular-nums">{usd(s.cents)}</span>
					</li>
				))}
			</ul>
			{others ? (
				<p className="text-muted-foreground text-xs">
					Also paid this month, counted once the day's exchange rate is in:{" "}
					{others}
				</p>
			) : null}
			<div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
				<Button nativeButton={false} render={<Link href="/plus" />} size="sm">
					<HeartIcon />
					Help pay for the servers
				</Button>
				{costs.updatedAt ? (
					<RelativeTime
						className="text-muted-foreground text-xs"
						date={costs.updatedAt}
						prefix="Azure list prices, updated"
					/>
				) : null}
			</div>
		</div>
	);
}

function ServerList({ costs }: { costs: ServerCostsResponse }) {
	return (
		<div className="rounded-2xl bg-card p-5">
			<h3 className="font-semibold text-sm">Monthly cost by server</h3>
			{costs.servers.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No game server is matched to a machine yet.
				</p>
			) : null}
			<ul className="mt-3 divide-y divide-border" data-testid="costs-servers">
				{costs.servers.map((s) => {
					const country = countryLabel(s.countryId);
					return (
						<li className="flex items-center gap-3 py-2.5" key={s.id}>
							<Flag code={s.countryId} label={country} />
							<div className="min-w-0 flex-1">
								<Link
									className="block truncate font-medium text-sm hover:underline pointer-coarse:-my-[3px] pointer-coarse:py-[3px]"
									href={`/servers/${s.id}` as Route}
								>
									{s.name}
								</Link>
								{country ? (
									<p className="text-muted-foreground text-xs">{country}</p>
								) : null}
							</div>
							<span className="shrink-0 font-medium text-sm tabular-nums">
								{usd(s.cents)}
							</span>
						</li>
					);
				})}
				{costs.sharedCents > 0 ? (
					<li className="flex items-center gap-3 py-2.5">
						<span
							aria-hidden="true"
							className="inline-block h-3 w-[18px] shrink-0 rounded-[2px] bg-muted"
						/>
						<div className="min-w-0 flex-1">
							<p className="font-medium text-sm">Shared</p>
							<p className="text-muted-foreground text-xs">
								Network and storage all servers use
							</p>
						</div>
						<span className="shrink-0 font-medium text-sm tabular-nums">
							{usd(costs.sharedCents)}
						</span>
					</li>
				) : null}
			</ul>
		</div>
	);
}

/**
 * Server costs on the Play page (titantf/titan#954): what supporters paid
 * this month (Titan+, shop and gems, donations, sponsored servers) against
 * what the game servers cost this month on Azure, and the cost of each
 * server. All in US dollars. Hidden until the first cost read of the month.
 */
export function ServerCostsSection() {
	const { data, isPending } = useQuery({
		queryFn: () => api.get<ServerCostsResponse>("/api/servers/costs"),
		queryKey: ["servers", "costs"],
		retry: false,
	});
	if (isPending) {
		return <Skeleton className="h-64 w-full rounded-2xl" />;
	}
	if (!data?.available) {
		return null;
	}
	return (
		<section
			aria-labelledby="costs-title"
			className="scroll-mt-20 space-y-3"
			id="server-costs"
		>
			<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase"
					id="costs-title"
				>
					Server costs
				</h2>
				<p className="text-muted-foreground text-sm">
					{monthLabel(data.month)}, in US dollars
				</p>
			</div>
			<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
				<RaisedPanel costs={data} />
				<ServerList costs={data} />
			</div>
		</section>
	);
}
