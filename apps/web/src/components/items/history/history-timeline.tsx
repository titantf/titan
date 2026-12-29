"use client";

import type { HistoryEvent } from "@hype/contracts/item-history";
import { cn } from "@hype/ui/lib/utils";

import { qualityVar } from "@/components/items/quality-chip";
import { LoadMore } from "@/components/market/use-cursor-list";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { type EventTone, eventKind, eventParts } from "./event-text";
import { Sentence } from "./history-parts";

/** The marker of each kind of step. `found` is filled with the item's quality colour. */
const TONES: Record<EventTone, string> = {
	end: "bg-destructive/10 text-destructive",
	found: "bg-[color-mix(in_srgb,var(--q)_32%,transparent)] text-foreground",
	quiet: "bg-muted text-muted-foreground",
	sale: "bg-success/15 text-success",
	trade: "bg-brand/25 text-brand-text",
	win: "bg-warning/15 text-warning",
};

/** The ids staff get with an entry, to find the order, trade or row behind it. */
function StaffRefs({ staff }: { staff: NonNullable<HistoryEvent["staff"]> }) {
	const refs = [
		staff.refType && staff.refId ? `${staff.refType} ${staff.refId}` : null,
		staff.rowId ? `row ${staff.rowId}` : null,
	].filter(Boolean);
	if (refs.length === 0) {
		return null;
	}
	return (
		<p className="break-all text-muted-foreground text-xs tabular-nums">
			Staff: {refs.join(", ")}
		</p>
	);
}

function EventRow({
	event,
	last,
	quality,
}: {
	event: HistoryEvent;
	/** Nothing below it: the rail ends at its marker. */
	last: boolean;
	quality: string;
}) {
	const kind = eventKind(event);
	const Icon = kind.icon;
	return (
		<li className="relative flex gap-3 py-2.5">
			{last ? null : (
				<span
					aria-hidden="true"
					className="absolute top-6 -bottom-6 left-[19px] w-0.5 bg-tint-strong"
				/>
			)}
			{/* The card colour under the tint keeps the rail from showing through. */}
			<span className="relative size-10 shrink-0 rounded-full bg-card">
				<span
					className={cn(
						"flex size-full items-center justify-center rounded-full",
						TONES[kind.tone]
					)}
					style={kind.tone === "found" ? qualityVar(quality) : undefined}
				>
					<Icon aria-hidden="true" className="size-[18px]" />
				</span>
			</span>
			<div className="min-w-0 flex-1 space-y-0.5 pt-0.5">
				<p className="text-[15px] leading-relaxed">
					<span className="sr-only">{kind.label}: </span>
					<Sentence parts={eventParts(event)} />
				</p>
				<p className="text-muted-foreground text-xs">
					<RelativeTime date={event.at} withTitle />
				</p>
				{event.staff ? <StaffRefs staff={event.staff} /> : null}
			</div>
		</li>
	);
}

/**
 * One copy's events, newest first, on a rail. "Load more" asks for the next
 * page; a failed page keeps what is shown and says so.
 */
export function HistoryTimeline({
	events,
	quality,
	total,
	more,
}: {
	events: readonly HistoryEvent[];
	quality: string;
	/** Events the viewer may see in all (the pages may not be loaded yet). */
	total: number;
	more: {
		error: unknown;
		fetchNextPage: () => unknown;
		hasNextPage: boolean;
		isFetchingNextPage: boolean;
	};
}) {
	return (
		<section
			aria-labelledby="item-history-title"
			className="rounded-3xl bg-card p-4 sm:p-6"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-2">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="item-history-title"
				>
					History
				</h2>
				<p className="text-muted-foreground text-sm">
					{countLabel(total, "event")}, newest first
				</p>
			</div>
			<ol>
				{events.map((event, index) => (
					<EventRow
						event={event}
						key={event.id}
						last={index === events.length - 1}
						quality={quality}
					/>
				))}
			</ol>
			{more.error && !more.isFetchingNextPage ? (
				<p className="pt-2 text-destructive text-sm" role="alert">
					The older events could not be loaded. Try again.
				</p>
			) : null}
			<div className="pt-2">
				<LoadMore noun="events" query={more} />
			</div>
		</section>
	);
}
