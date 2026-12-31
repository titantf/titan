"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { InboxIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useState } from "react";
// The notifications page's filters: the toolbar (unread, search, year,
// sort), the result count, and the category rail (desktop) and chips (phone).
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { Num } from "@/components/core/num";
import type { NotificationSummary } from "@/components/core/types";
import { FilterChip } from "@/components/site/filter-chip";
import { FiltersButton } from "@/components/site/filters-button";
import { SearchField } from "@/components/site/search-field";
import { TAP_TALL } from "@/lib/tap-area";
import {
	categoryOf,
	formatCount,
	TILE,
	tileStyle,
} from "./notification-categories";
import type { NotificationView } from "./notification-view";

/** Label, icon and hue of a tab: a category, or "All" without one. */
const tabMeta = (category?: string) =>
	category ? categoryOf(category) : { hue: 222, icon: InboxIcon, label: "All" };

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

type SetView = (patch: Partial<NotificationView>) => void;

/** All or unread only. */
function ShowChips({
	view,
	setView,
	unread,
}: {
	view: NotificationView;
	setView: SetView;
	unread: number;
}) {
	return (
		<fieldset className="flex w-fit shrink-0 gap-1.5">
			<legend className="sr-only">Show</legend>
			<FilterChip
				onClick={() => setView({ unread: undefined })}
				pressed={!view.unread}
			>
				All
			</FilterChip>
			<FilterChip
				count={unread > 0 ? unread : undefined}
				onClick={() => setView({ unread: true })}
				pressed={Boolean(view.unread)}
			>
				Unread
			</FilterChip>
		</fieldset>
	);
}

/** The year the notifications are from, or any time. */
function YearSelect({
	view,
	setView,
	years,
	id,
	className,
}: {
	view: NotificationView;
	setView: SetView;
	years: number[];
	id?: string;
	className?: string;
}) {
	return (
		<OptionSelect
			aria-label={id ? undefined : "Year"}
			className={className}
			id={id}
			onValueChange={(next) =>
				setView({
					year: next ? Number(next) : undefined,
				})
			}
			options={[
				{ label: "Any time", value: "" },
				...(view.year && !years.includes(view.year)
					? [view.year, ...years]
					: years
				).map((y) => ({ label: String(y), value: String(y) })),
			]}
			value={view.year ? String(view.year) : ""}
		/>
	);
}

/**
 * Unread and year on a phone: a Filters button and the shared sheet from the
 * bottom (the view lives in the URL, so it survives navigation).
 */
function PhoneFilters({
	view,
	setView,
	unread,
	years,
}: {
	view: NotificationView;
	setView: SetView;
	unread: number;
	years: number[];
}) {
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const yearId = `${useId()}-year`;
	const active = (view.unread ? 1 : 0) + (view.year ? 1 : 0);
	return (
		<>
			<FiltersButton
				active={active}
				className="sm:hidden"
				onClick={() => setSheetOpen(true)}
			/>
			{sheetMounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={() => setView({ unread: undefined, year: undefined })}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					showLabel="Show notifications"
				>
					<div className="flex flex-col gap-4 pb-2 text-sm">
						<ShowChips setView={setView} unread={unread} view={view} />
						<div className="flex flex-col gap-2">
							<label className="text-muted-foreground" htmlFor={yearId}>
								Year
							</label>
							<YearSelect
								className="w-full"
								id={yearId}
								setView={setView}
								view={view}
								years={years}
							/>
						</div>
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

/**
 * Search, unread, year and sort. On a phone unread and year fold into the
 * Filters sheet; the search and the sort stay in the row.
 */
export function NotificationToolbar({
	view,
	setView,
	search,
	onSearch,
	unread,
	years,
}: {
	view: NotificationView;
	setView: SetView;
	search: string;
	onSearch: (value: string) => void;
	unread: number;
	years: number[];
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<div className="hidden sm:contents">
				<ShowChips setView={setView} unread={unread} view={view} />
			</div>
			<PhoneFilters
				setView={setView}
				unread={unread}
				view={view}
				years={years}
			/>
			<SearchField
				className="order-first w-full sm:order-none sm:w-auto sm:min-w-52 sm:flex-1"
				label="Search notifications"
				onChange={onSearch}
				placeholder="Search notifications"
				value={search}
			/>
			<div className="ml-auto flex gap-2 sm:ml-0">
				<div className="hidden sm:contents">
					<YearSelect setView={setView} view={view} years={years} />
				</div>
				<OptionSelect
					aria-label="Sort"
					onValueChange={(next) =>
						setView({
							sort: next === "oldest" ? "oldest" : undefined,
						})
					}
					options={[
						{ label: "Newest first", value: "newest" },
						{ label: "Oldest first", value: "oldest" },
					]}
					value={view.sort === "oldest" ? "oldest" : "newest"}
				/>
			</div>
		</div>
	);
}

/** How many the list holds: all with the unread ones, or only the unread. */
export function ResultCount({
	summary,
	unreadOnly = false,
}: {
	summary?: NotificationSummary;
	unreadOnly?: boolean;
}) {
	const count = unreadOnly ? summary?.unread : summary?.total;
	return (
		<p className="text-muted-foreground text-sm" role="status">
			{summary && count !== undefined ? (
				<>
					<span className="font-medium text-foreground tabular-nums">
						<Num value={count} />
					</span>{" "}
					{unreadOnly ? "unread " : null}
					{count === 1 ? "notification" : "notifications"}
					{summary.unread > 0 && !unreadOnly ? (
						<>
							{", "}
							<span className="font-medium text-brand-text tabular-nums">
								<Num value={summary.unread} /> unread
							</span>
						</>
					) : null}
				</>
			) : (
				" "
			)}
		</p>
	);
}

export function RailItem({
	active,
	category,
	count,
	total,
	onSelect,
}: {
	active: boolean;
	category?: string;
	count: number;
	total: number;
	onSelect: () => void;
}) {
	const meta = tabMeta(category);
	const Icon = meta.icon;
	return (
		<button
			aria-current={active ? "page" : undefined}
			className={cn(
				"flex pointer-coarse:min-h-[44px] w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm outline-none transition-colors",
				"focus-visible:ring-2 focus-visible:ring-ring",
				active
					? "bg-muted font-semibold text-foreground"
					: "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
			)}
			onClick={onSelect}
			type="button"
		>
			<span
				className={cn(TILE, "size-7 rounded-lg")}
				style={tileStyle(meta.hue)}
			>
				<Icon aria-hidden="true" className="size-4" />
			</span>
			<span className="flex-1 truncate">{meta.label}</span>
			{count > 0 ? (
				<span className="rounded-full bg-brand px-1.5 font-bold text-[11px] text-brand-foreground tabular-nums leading-5">
					<span className="sr-only">Unread: </span>
					{formatCount(count)}
				</span>
			) : null}
			{count === 0 && total > 0 ? (
				<span className="text-muted-foreground text-xs tabular-nums">
					{total > 999 ? "999+" : String(total)}
				</span>
			) : null}
		</button>
	);
}

export function Chip({
	active,
	category,
	count,
	onSelect,
}: {
	active: boolean;
	category?: string;
	count: number;
	onSelect: () => void;
}) {
	const meta = tabMeta(category);
	const Icon = meta.icon;
	return (
		<button
			aria-current={active ? "page" : undefined}
			className={cn(
				TAP_TALL,
				"flex h-[36px] shrink-0 items-center gap-1.5 rounded-full pr-3 pl-1 text-sm outline-none transition-colors",
				"focus-visible:ring-2 focus-visible:ring-ring",
				active
					? "bg-foreground font-semibold text-background"
					: "bg-muted text-foreground"
			)}
			onClick={onSelect}
			type="button"
		>
			<span
				className={cn(TILE, "size-7 rounded-full")}
				style={tileStyle(meta.hue)}
			>
				<Icon aria-hidden="true" className="size-3.5" />
			</span>
			{meta.label}
			{count > 0 ? (
				<span className="rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground tabular-nums leading-4">
					<span className="sr-only">Unread: </span>
					{formatCount(count)}
				</span>
			) : null}
		</button>
	);
}
