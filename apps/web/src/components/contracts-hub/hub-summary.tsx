"use client";

// The right side panel of a hub tab (#1264): every clock and count of the tab
// in one place, beside its list, instead of a summary row, zone headings and
// tiles that each said part of it. Daily contracts get their drop details
// (next drop, slots), as the drops column did before the tabs; the Contract
// market its restock and today's side contracts. On a phone it sits over the
// list, so "Claim all" stays above the fold; the market's four rows stand two by
// two there, so its contracts start on the first screen (#1602).
import { formatSpan } from "@hype/contracts/contract-time";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { FestiveProgress } from "./festive-progress";
import { LocalTime } from "./hub-clock";
import {
	displayState,
	endingSoonest,
	ms,
	openCount,
	readyIds,
} from "./hub-model";
import type { ContractsTab } from "./hub-tabs";
import { kindLabel } from "./kind-meta";
import type { ContractsHub, HubActions } from "./types";

interface CellProps {
	hub: ContractsHub;
	nowMs: number;
}

function Row({
	label,
	value,
	note,
	tone,
	action,
}: {
	label: string;
	value: ReactNode;
	note: ReactNode;
	tone?: string;
	action?: ReactNode;
}) {
	return (
		<div className="flex items-center justify-between gap-3 px-4 py-3 max-sm:flex-wrap">
			<div className="min-w-0">
				<dt className="text-muted-foreground text-xs">{label}</dt>
				<dd
					className={cn(
						"mt-1 font-display font-extrabold text-xl uppercase tabular-nums leading-none",
						tone
					)}
				>
					{value}
				</dd>
				<dd className="mt-1 text-muted-foreground text-xs">{note}</dd>
			</div>
			{action}
		</div>
	);
}

function ReadyRow({
	hub,
	nowMs,
	actions,
}: CellProps & { actions: HubActions }) {
	const ready = readyIds(hub.contracts, nowMs);
	const claiming = ready.some((id) => actions.pending.includes(id));
	const has = ready.length > 0;
	return (
		<Row
			action={
				has ? (
					<Button
						className="shrink-0"
						disabled={claiming}
						onClick={() => actions.onClaim(ready)}
					>
						{ready.length > 1 ? `Claim all ${ready.length}` : "Claim"}
					</Button>
				) : null
			}
			label="Ready to claim"
			note={
				has ? "Paid to your account at once" : "Finished contracts wait here"
			}
			tone={has ? "text-success" : undefined}
			value={ready.length}
		/>
	);
}

function SoonestRow({ hub, nowMs }: CellProps) {
	const soonest = endingSoonest(hub.contracts, nowMs);
	const late =
		soonest !== null && displayState(soonest.contract, nowMs) === "late";
	return (
		<Row
			label={late ? "Late, fee charged in" : "Runs out first"}
			note={
				soonest
					? `${soonest.contract.name || "Contract"} (${kindLabel(soonest.contract)})`
					: "Nothing is on a clock"
			}
			tone={late ? "text-destructive" : undefined}
			value={soonest ? formatSpan(soonest.endsAt - nowMs) : "None"}
		/>
	);
}

function RestockRow({ hub, nowMs }: CellProps) {
	const restock = ms(hub.jobs.nextRestockAt) ?? nowMs;
	return (
		<Row
			label="Market restocks in"
			note={
				<>
					<LocalTime date={restock} nowMs={nowMs} />, your time
				</>
			}
			value={formatSpan(restock - nowMs)}
		/>
	);
}

function SideRow({ hub }: Pick<CellProps, "hub">) {
	return (
		<Row
			label="Side contracts today"
			note="They pop up during a round on a Titan server"
			value={`${hub.side.today} of ${hub.side.perDay}`}
		/>
	);
}

function DropRow({ hub, nowMs }: CellProps) {
	const drop = ms(hub.quests.nextDropAt);
	const held = openCount(hub.contracts, "quest", nowMs);
	const full = held >= hub.quests.max;
	// No drop time: the next check while you play on Titan drops it.
	let value = "When you play";
	if (full) {
		value = "Slots full";
	} else if (drop !== null && drop > nowMs) {
		value = formatSpan(drop - nowMs);
	}
	return (
		<Row
			label="Next daily contract in"
			note={
				full
					? "Finish one to free a slot"
					: "It drops while you are on a Titan server"
			}
			value={value}
		/>
	);
}

function SlotsRow({ hub, nowMs }: CellProps) {
	const held = openCount(hub.contracts, "quest", nowMs);
	return (
		<Row
			label="Daily slots"
			note="Daily contracts have no time limit"
			value={`${held} of ${hub.quests.max}`}
		/>
	);
}

const TITLE: Record<ContractsTab, string> = {
	bounties: "Market",
	campaign: "Progress",
	daily: "Drops",
};

/**
 * The side panel of a tab. Daily contracts pay out on their own, so Daily
 * shows "Ready to claim" only while something waits.
 */
export function HubPanel({
	hub,
	nowMs,
	actions,
	tab,
	className,
}: CellProps & {
	actions: HubActions;
	tab: ContractsTab;
	className?: string;
}) {
	const showReady =
		tab !== "daily" || readyIds(hub.contracts, nowMs).length > 0;
	return (
		<aside
			aria-labelledby="hub-panel"
			className={cn("flex flex-col gap-3", className)}
		>
			<section className="overflow-hidden rounded-2xl bg-card">
				<h2
					className="border-b px-4 py-3 font-display font-extrabold text-lg uppercase leading-none"
					id="hub-panel"
				>
					{TITLE[tab]}
				</h2>
				<dl
					className={cn(
						"divide-y",
						tab === "bounties" &&
							"max-lg:grid max-lg:grid-cols-2 max-lg:*:even:border-l max-lg:*:nth-3:border-b-0"
					)}
				>
					{showReady ? (
						<ReadyRow actions={actions} hub={hub} nowMs={nowMs} />
					) : null}
					{tab === "daily" ? (
						<>
							<DropRow hub={hub} nowMs={nowMs} />
							<SlotsRow hub={hub} nowMs={nowMs} />
						</>
					) : (
						<SoonestRow hub={hub} nowMs={nowMs} />
					)}
					{tab === "bounties" ? (
						<>
							<RestockRow hub={hub} nowMs={nowMs} />
							<SideRow hub={hub} />
						</>
					) : null}
				</dl>
			</section>
			<FestiveProgress contracts={hub.contracts} nowMs={nowMs} />
		</aside>
	);
}
