"use client";

import {
	STAFF_ACTION_FILTER_LABELS,
	STAFF_ACTION_FILTERS,
	type StaffActionFilter,
	type StaffActionRow,
} from "@hype/contracts/staff-profile";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { RelativeTime } from "@/components/site/relative-time";
import { smallAvatar } from "@/lib/avatar";
import { useStaffActions } from "./queries";
import { chartTint, chartVar, SOURCE_STYLE } from "./source-style";

/** The chip filter lives in the address as `?actions=` (default: all). */
const FILTER_DEFAULTS = { actions: "all" };

const filterOf = (value: string): StaffActionFilter =>
	(STAFF_ACTION_FILTERS as readonly string[]).includes(value)
		? (value as StaffActionFilter)
		: "all";

/** All, Bans, Kicks …: a sideways scroll row on phones. */
function FilterChips({
	onPick,
	value,
}: {
	onPick: (value: StaffActionFilter) => void;
	value: StaffActionFilter;
}) {
	return (
		<ul
			aria-label="Show actions of one kind"
			className="page-bleed mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
		>
			{STAFF_ACTION_FILTERS.map((f) => {
				const on = f === value;
				return (
					<li className="shrink-0" key={f}>
						<button
							aria-pressed={on}
							className={cn(
								"inline-flex h-8 items-center rounded-full px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								on
									? "bg-foreground text-background"
									: "bg-tint text-muted-foreground hover:text-foreground"
							)}
							onClick={() => onPick(f)}
							type="button"
						>
							{STAFF_ACTION_FILTER_LABELS[f]}
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/** Who the action was on: their face and name. */
function Target({ row }: { row: StaffActionRow }) {
	if (!row.target) {
		return null;
	}
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<Avatar className="size-5 shrink-0">
				<AvatarImage alt="" src={smallAvatar(row.target.avatar)} />
				<ClassAvatarFallback seed={row.target.name} />
			</Avatar>
			<span className="truncate">{row.target.name}</span>
		</span>
	);
}

/**
 * One action: a round icon in its kind's colour, the kind and who it was on,
 * then the reason, the server and when. Two lines on phones, one on wide
 * screens. Leads to the ticket or the player's staff page when there is one.
 */
function ActionRow({ row }: { row: StaffActionRow }) {
	const style = SOURCE_STYLE[row.source];
	const Icon = style.icon;
	const body = (
		<>
			<span
				aria-hidden
				className="flex size-7 shrink-0 items-center justify-center rounded-full"
				style={{
					backgroundColor: chartTint(style.color),
					color: chartVar(style.color),
				}}
			>
				<Icon className="size-3.5" />
			</span>
			<span className="grid min-w-0 flex-1 gap-x-3 gap-y-0.5 text-sm md:grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto] md:items-center">
				<span className="flex min-w-0 items-center gap-2">
					<span
						className={cn(
							"shrink-0 font-medium",
							row.revoked && "text-muted-foreground line-through"
						)}
					>
						{style.label}
					</span>
					{row.revoked ? (
						<span className="shrink-0 text-muted-foreground text-xs">
							taken back
						</span>
					) : null}
					<Target row={row} />
				</span>
				<span className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs md:text-sm">
					<span className="min-w-0 truncate">
						{[row.reason, row.where].filter(Boolean).join(" · ")}
					</span>
					<RelativeTime
						className="ml-auto shrink-0 tabular-nums md:hidden"
						date={row.createdAt}
						withTitle
					/>
				</span>
				<RelativeTime
					className="hidden shrink-0 text-muted-foreground tabular-nums md:block"
					date={row.createdAt}
					withTitle
				/>
			</span>
		</>
	);
	const classes =
		"flex items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors";
	return row.href ? (
		<Link
			className={cn(
				classes,
				"hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
			)}
			href={row.href as Route}
		>
			{body}
		</Link>
	) : (
		<div className={classes}>{body}</div>
	);
}

const ROW_KEYS = ["a", "b", "c", "d", "e"];

function RowsSkeleton() {
	return (
		<div aria-busy="true" className="space-y-2">
			<span className="sr-only">Loading actions</span>
			{ROW_KEYS.map((k) => (
				<div className="flex items-center gap-3 px-2 py-2" key={k}>
					<Skeleton className="size-7 shrink-0 rounded-full" />
					<Skeleton className="h-4 flex-1" />
				</div>
			))}
		</div>
	);
}

/** "Recent actions": their staff actions, newest first, one kind at a time. */
export function RecentActions({ userId }: { userId: string }) {
	const [filters, setFilters] = useUrlFilters(FILTER_DEFAULTS);
	const type = filterOf(filters.actions);
	const query = useStaffActions(userId, type);
	const rows = query.data?.pages.flatMap((p) => p.items) ?? [];
	return (
		<Panel>
			<PanelTitle hint="Newest first" title="Recent actions" />
			<FilterChips onPick={(f) => setFilters({ actions: f })} value={type} />
			<div className="mt-3">
				{query.isPending ? <RowsSkeleton /> : null}
				{query.isError ? (
					<p className="px-2 text-muted-foreground text-sm">
						The actions could not be loaded. Try again in a moment.
					</p>
				) : null}
				{query.isSuccess && rows.length === 0 ? (
					<p className="px-2 text-muted-foreground text-sm">
						{type === "all"
							? "No staff actions yet."
							: `No ${STAFF_ACTION_FILTER_LABELS[type].toLowerCase()} yet.`}
					</p>
				) : null}
				{rows.length > 0 ? (
					<ul className="space-y-2">
						{rows.map((row) => (
							<li key={row.id}>
								<ActionRow row={row} />
							</li>
						))}
					</ul>
				) : null}
				{query.hasNextPage ? (
					<div className="mt-3 flex justify-center">
						<Button
							disabled={query.isFetchingNextPage}
							onClick={() => query.fetchNextPage()}
							variant="secondary"
						>
							{query.isFetchingNextPage ? "Loading…" : "Show more"}
						</Button>
					</div>
				) : null}
			</div>
		</Panel>
	);
}
