"use client";

import { Checkbox } from "@hype/ui/components/checkbox";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon, PinIcon } from "lucide-react";

import { RelativeTime } from "@/components/site/relative-time";

import { KindIcon, ReasonChip, SEVERITY_RAIL } from "./moderation-bits";
import { itemSeverity, KIND_LABEL, reasonCounts } from "./moderation-logic";
import type { ModItem } from "./types";

function excerpt(item: ModItem): string {
	return item.title ?? item.body;
}

function RowChips({ item }: { item: ModItem }) {
	const reasons = reasonCounts(item);
	const removed = item.status === "removed";
	if (reasons.length === 0 && !removed) {
		return null;
	}
	return (
		<div className="mt-2 flex flex-wrap items-center gap-1.5">
			{removed ? (
				<span className="rounded-full bg-foreground/8 px-2 py-0.5 font-medium text-xs">
					Removed
				</span>
			) : null}
			{reasons.slice(0, 2).map((r) => (
				<ReasonChip count={r.count} key={r.reason} reason={r.reason} />
			))}
			{item.reports.length > 0 ? (
				<span className="text-muted-foreground text-xs">
					{item.reports.length}{" "}
					{item.reports.length === 1 ? "report" : "reports"}
					{item.reportsDismissed ? ", kept" : ""}
				</span>
			) : null}
		</div>
	);
}

function ModerationRow({
	item,
	active,
	checked,
	onOpen,
	onToggle,
}: {
	item: ModItem;
	active: boolean;
	checked: boolean;
	onOpen: (id: string) => void;
	onToggle: (id: string) => void;
}) {
	const severity = itemSeverity(item);
	const removed = item.status === "removed";
	return (
		<li
			className={cn(
				"relative flex gap-3 px-3 py-3 transition-colors",
				active ? "bg-accent" : "hover:bg-muted/60"
			)}
			data-active={active ? "" : undefined}
			data-mod-item={item.id}
		>
			{severity && !removed ? (
				<span
					aria-hidden="true"
					className={cn(
						"absolute inset-y-2 left-0 w-[3px] rounded-r-full",
						SEVERITY_RAIL[severity]
					)}
				/>
			) : null}
			<Checkbox
				aria-label={`Select ${KIND_LABEL[item.kind].toLowerCase()} by ${item.author.name}`}
				checked={checked}
				className="mt-0.5"
				onCheckedChange={() => onToggle(item.id)}
			/>
			<button
				className="min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => onOpen(item.id)}
				type="button"
			>
				<div className="flex items-center gap-1.5 text-muted-foreground text-xs">
					<KindIcon className="size-3.5" kind={item.kind} />
					<span>{KIND_LABEL[item.kind]}</span>
					<span aria-hidden="true">·</span>
					<span className="truncate">{item.author.name}</span>
					<RelativeTime className="ml-auto shrink-0" date={item.createdAt} />
				</div>
				<p
					className={cn(
						"mt-1 line-clamp-2 text-sm leading-snug",
						item.title ? "font-semibold" : "",
						removed ? "text-muted-foreground line-through" : ""
					)}
				>
					{item.pinned ? (
						<PinIcon
							aria-label="Pinned"
							className="mr-1 inline size-3.5 align-[-2px]"
						/>
					) : null}
					{item.locked ? (
						<LockIcon
							aria-label="Locked"
							className="mr-1 inline size-3.5 align-[-2px]"
						/>
					) : null}
					{excerpt(item)}
				</p>
				<RowChips item={item} />
			</button>
		</li>
	);
}

export function ModerationList({
	items,
	activeId,
	selected,
	onOpen,
	onToggle,
}: {
	items: ModItem[];
	activeId: string | null;
	selected: ReadonlySet<string>;
	onOpen: (id: string) => void;
	onToggle: (id: string) => void;
}) {
	return (
		<ul aria-label="Moderation items" className="divide-y">
			{items.map((item) => (
				<ModerationRow
					active={item.id === activeId}
					checked={selected.has(item.id)}
					item={item}
					key={item.id}
					onOpen={onOpen}
					onToggle={onToggle}
				/>
			))}
		</ul>
	);
}
