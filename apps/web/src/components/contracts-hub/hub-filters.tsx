"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { RelativeTime } from "@/components/site/relative-time";

import { kindCounts, readyIds } from "./hub-model";
import { KIND, kindVars } from "./kind-meta";
import type {
	ContractKind,
	ContractsHub,
	HubFilter,
	KindFilter,
	ShowFilter,
} from "./types";

const KINDS: ContractKind[] = ["job", "side", "class", "quest", "challenge"];
const SHOWS: { id: ShowFilter; label: string }[] = [
	{ id: "open", label: "Active" },
	{ id: "ready", label: "Ready to claim" },
	{ id: "done", label: "Finished" },
];

function Chip({
	pressed,
	onPress,
	children,
	count,
}: {
	pressed: boolean;
	onPress: () => void;
	children: ReactNode;
	count?: number;
}) {
	return (
		<button
			aria-pressed={pressed}
			className={cn(
				"inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-sm outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring sm:px-3",
				pressed
					? "bg-primary text-primary-foreground"
					: "bg-tint text-foreground hover:bg-tint-strong"
			)}
			onClick={onPress}
			type="button"
		>
			{children}
			{count === undefined ? null : (
				<span
					className={cn(
						"text-xs tabular-nums",
						pressed ? "opacity-80" : "text-muted-foreground"
					)}
				>
					{count}
				</span>
			)}
		</button>
	);
}

/**
 * Two rows of chips: which kind, and which state. Each kind chip carries
 * the colour its cards wear. On a phone the kind row is one line that
 * scrolls sideways and stays at the top while the board scrolls.
 */
export function HubFilters({
	hub,
	nowMs,
	filter,
	onChange,
}: {
	hub: ContractsHub;
	nowMs: number;
	filter: HubFilter;
	onChange: (next: HubFilter) => void;
}) {
	const counts = kindCounts(hub.contracts, filter.show, nowMs);
	const ready = readyIds(hub.contracts, nowMs).length;
	const kind = (id: KindFilter) => onChange({ ...filter, kind: id });
	return (
		<div className="contents md:flex md:flex-wrap md:items-center md:justify-between md:gap-x-6 md:gap-y-2">
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset will not shrink below its content, the chip row has to scroll */}
			<div
				aria-label="Kind"
				className="sticky top-0 z-10 -mx-4 -my-2 flex gap-1.5 overflow-x-auto bg-background px-4 py-2 md:static md:m-0 md:flex-wrap md:overflow-visible md:bg-transparent md:p-0"
				role="group"
			>
				<Chip
					count={counts.all}
					onPress={() => kind("all")}
					pressed={filter.kind === "all"}
				>
					All
				</Chip>
				{KINDS.map((id) => (
					<Chip
						count={counts[id]}
						key={id}
						onPress={() => kind(id)}
						pressed={filter.kind === id}
					>
						<span
							aria-hidden="true"
							className="size-2.5 rounded-[3px] bg-(--kind)"
							style={kindVars(id)}
						/>
						{KIND[id].plural}
					</Chip>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				{/* biome-ignore lint/a11y/useSemanticElements: same as the kind row */}
				<div aria-label="State" className="flex flex-wrap gap-1.5" role="group">
					{SHOWS.map((show) => (
						<Chip
							count={show.id === "ready" ? ready : undefined}
							key={show.id}
							onPress={() => onChange({ ...filter, show: show.id })}
							pressed={filter.show === show.id}
						>
							{show.label}
						</Chip>
					))}
				</div>
				{hub.syncedAt ? (
					<p className="text-muted-foreground text-xs">
						Progress from the game:{" "}
						<RelativeTime date={hub.syncedAt} withTitle />
					</p>
				) : null}
			</div>
		</div>
	);
}
