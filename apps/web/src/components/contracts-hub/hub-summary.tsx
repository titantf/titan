"use client";

import { formatSpan } from "@hype/contracts/contract-time";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { LocalTime } from "./hub-clock";
import {
	displayState,
	endingSoonest,
	ms,
	openCount,
	readyIds,
} from "./hub-model";
import { questSlots } from "./hub-words";
import { kindLabel } from "./kind-meta";
import type { ContractsHub, HubActions } from "./types";

function Cell({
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
		<div className="flex flex-wrap items-start justify-between gap-2 bg-card px-3 py-3 sm:px-4">
			<div className="min-w-0">
				<dt className="text-muted-foreground text-xs">{label}</dt>
				<dd
					className={cn(
						"mt-1 font-display font-extrabold text-2xl uppercase tabular-nums leading-none",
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

/**
 * The four clocks of the hub in one row: what can be claimed, what runs out
 * first, when the job board restocks and when the next quest drops.
 */
export function HubSummary({
	hub,
	nowMs,
	actions,
}: {
	hub: ContractsHub;
	nowMs: number;
	actions: HubActions;
}) {
	const ready = readyIds(hub.contracts, nowMs);
	const soonest = endingSoonest(hub.contracts, nowMs);
	const restock = ms(hub.jobs.nextRestockAt) ?? nowMs;
	const drop = ms(hub.quests.nextDropAt);
	const quests = openCount(hub.contracts, "quest", nowMs);
	const claiming = ready.some((id) => actions.pending.includes(id));
	const late =
		soonest !== null && displayState(soonest.contract, nowMs) === "late";
	// No drop time: the next check while you play on Titan drops it.
	let questValue = "When you play";
	if (quests >= hub.quests.max) {
		questValue = "Slots full";
	} else if (drop !== null && drop > nowMs) {
		questValue = formatSpan(drop - nowMs);
	}

	return (
		<dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border lg:grid-cols-4">
			<Cell
				action={
					ready.length > 0 ? (
						<Button
							className="self-end"
							disabled={claiming}
							onClick={() => actions.onClaim(ready)}
						>
							{ready.length > 1 ? `Claim all ${ready.length}` : "Claim"}
						</Button>
					) : null
				}
				label="Ready to claim"
				note={
					ready.length > 0
						? "Paid to your account at once"
						: "Finished contracts wait here"
				}
				tone={ready.length > 0 ? "text-success" : undefined}
				value={ready.length}
			/>
			<Cell
				label={late ? "Late, fee charged in" : "Runs out first"}
				note={
					soonest
						? `${soonest.contract.name || "Quest"} (${kindLabel(soonest.contract)})`
						: "Nothing is on a clock"
				}
				tone={late ? "text-destructive" : undefined}
				value={soonest ? formatSpan(soonest.endsAt - nowMs) : "None"}
			/>
			<Cell
				label="Jobs restock in"
				note={
					<>
						<LocalTime date={restock} nowMs={nowMs} />, your time
					</>
				}
				value={formatSpan(restock - nowMs)}
			/>
			<Cell
				label="Next quest in"
				note={
					quests >= hub.quests.max
						? "Finish a quest to free a slot"
						: questSlots(quests, hub.quests.max)
				}
				value={questValue}
			/>
		</dl>
	);
}
