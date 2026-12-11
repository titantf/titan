"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Kbd } from "@hype/ui/components/kbd";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, SearchIcon, Trash2Icon, XIcon } from "lucide-react";
import type { RefObject } from "react";
import type { ModCounts } from "./moderation-logic";
import { KIND_FILTERS, REASON_LABEL, REMOVE_REASONS } from "./moderation-logic";
import type { ModFilters, ModView } from "./types";

const VIEWS: { label: string; value: ModView }[] = [
	{ label: "Queue", value: "queue" },
	{ label: "All content", value: "all" },
	{ label: "Removed", value: "removed" },
	{ label: "Log", value: "log" },
];

function waitedFor(ms: number): string {
	const h = Math.max(0, (Date.now() - ms) / 3_600_000);
	return h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h)} h`;
}

function Stat({
	label,
	value,
	warn = false,
}: {
	label: string;
	value: string;
	warn?: boolean;
}) {
	return (
		<div className="rounded-xl border px-4 py-3">
			<div className="text-muted-foreground text-xs">{label}</div>
			<div
				className={cn(
					"mt-0.5 text-2xl font-semibold tracking-tight tabular-nums",
					warn ? "text-amber-700 dark:text-amber-300" : ""
				)}
			>
				{value}
			</div>
		</div>
	);
}

export function StatStrip({
	counts,
	actionsToday,
}: {
	counts: ModCounts;
	actionsToday: number;
}) {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			<Stat
				label="Waiting"
				value={String(counts.waiting)}
				warn={counts.waiting > 0}
			/>
			<Stat
				label="Oldest waiting"
				value={counts.oldestWaiting ? waitedFor(counts.oldestWaiting) : "None"}
			/>
			<Stat label="Removed" value={String(counts.removed)} />
			<Stat label="Actions today" value={String(actionsToday)} />
		</div>
	);
}

export function ViewTabs({
	value,
	waiting,
	onChange,
}: {
	value: ModView;
	waiting: number;
	onChange: (v: ModView) => void;
}) {
	return (
		<div
			aria-label="View"
			className="bg-muted flex gap-1 rounded-lg p-[3px]"
			role="tablist"
		>
			{VIEWS.map((v) => (
				<button
					aria-selected={v.value === value}
					className={cn(
						"rounded-md px-2.5 py-1 text-sm transition-colors",
						v.value === value
							? "bg-background font-medium shadow-sm"
							: "text-muted-foreground hover:text-foreground"
					)}
					key={v.value}
					onClick={() => onChange(v.value)}
					role="tab"
					type="button"
				>
					{v.label}
					{v.value === "queue" && waiting > 0 ? (
						<span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-white tabular-nums">
							{waiting}
						</span>
					) : null}
				</button>
			))}
		</div>
	);
}

export function SearchAndReason({
	q,
	reason,
	onQ,
	onReason,
	searchRef,
}: {
	q: string;
	reason: ModFilters["reason"];
	onQ: (q: string) => void;
	onReason: (r: ModFilters["reason"]) => void;
	searchRef: RefObject<HTMLInputElement | null>;
}) {
	return (
		<div className="flex w-full flex-1 flex-wrap items-center gap-2 sm:w-auto">
			<div className="relative min-w-40 flex-1">
				<SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
				<Input
					aria-label="Search text and authors"
					className="pl-8"
					onChange={(e) => onQ(e.target.value)}
					placeholder="Search"
					ref={searchRef}
					value={q}
				/>
			</div>
			<NativeSelect
				aria-label="Reason"
				className="w-40"
				onChange={(e) => onReason(e.target.value as ModFilters["reason"])}
				value={reason}
			>
				<option value="any">Any reason</option>
				{REMOVE_REASONS.map((r) => (
					<option key={r} value={r}>
						{REASON_LABEL[r]}
					</option>
				))}
			</NativeSelect>
		</div>
	);
}

export function KindChips({
	value,
	onChange,
}: {
	value: ModFilters["kind"];
	onChange: (k: ModFilters["kind"]) => void;
}) {
	return (
		<div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
			{KIND_FILTERS.map((k) => (
				<button
					aria-pressed={k.value === value}
					className={cn(
						"shrink-0 rounded-full border px-3 py-1 text-sm transition-colors",
						k.value === value
							? "border-foreground bg-foreground text-background"
							: "hover:bg-muted"
					)}
					key={k.value}
					onClick={() => onChange(k.value)}
					type="button"
				>
					{k.label}
				</button>
			))}
		</div>
	);
}

export function BulkBar({
	count,
	onKeep,
	onRemove,
	onClear,
}: {
	count: number;
	onKeep: () => void;
	onRemove: () => void;
	onClear: () => void;
}) {
	return (
		<div className="bg-foreground text-background flex flex-wrap items-center gap-2 rounded-xl px-3 py-2">
			<span className="text-sm font-medium">{count} selected</span>
			<Button
				className="ml-auto"
				onClick={onKeep}
				size="sm"
				variant="secondary"
			>
				<CheckIcon /> Keep
			</Button>
			<Button onClick={onRemove} size="sm" variant="destructive">
				<Trash2Icon /> Remove
			</Button>
			<Button
				aria-label="Clear selection"
				className="text-background hover:bg-background/15 hover:text-background"
				onClick={onClear}
				size="icon-sm"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</div>
	);
}

const HINTS: [string[], string][] = [
	[["J", "K"], "move"],
	[["Y"], "keep"],
	[["R"], "remove"],
	[["X"], "select"],
	[["L"], "lock"],
	[["/"], "search"],
];

export function KeyHints() {
	return (
		<p className="text-muted-foreground hidden flex-wrap gap-x-3 gap-y-1 border-t px-3 py-2.5 text-xs lg:flex">
			{HINTS.map(([keys, label]) => (
				<span className="inline-flex items-center gap-1" key={label}>
					{keys.map((k) => (
						<Kbd key={k}>{k}</Kbd>
					))}
					{label}
				</span>
			))}
		</p>
	);
}
