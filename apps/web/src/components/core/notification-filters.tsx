"use client";

import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@hype/ui/components/input-group";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { InboxIcon, SearchIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
// The notifications page's filters: the toolbar (unread, search, year,
// sort), the result count, and the category rail (desktop) and chips (phone).
import { Num } from "@/components/core/num";

import {
	categoryOf,
	formatCount,
	TILE,
	tileStyle,
} from "./notification-categories";
import type { NotificationView } from "./notification-view";
import type { NotificationSummary } from "./types";

/** Label, icon and hue of a tab: a category, or "All" without one. */
const tabMeta = (category?: string) =>
	category ? categoryOf(category) : { hue: 222, icon: InboxIcon, label: "All" };

export function NotificationToolbar({
	view,
	setView,
	search,
	onSearch,
	unread,
	years,
}: {
	view: NotificationView;
	setView: (patch: Partial<NotificationView>) => void;
	search: string;
	onSearch: (value: string) => void;
	unread: number;
	years: number[];
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<fieldset className="flex shrink-0 gap-0.5 rounded-full border-0 bg-muted p-0.5">
				<legend className="sr-only">Show</legend>
				<Segment
					active={!view.unread}
					onClick={() => setView({ unread: undefined })}
				>
					All
				</Segment>
				<Segment
					active={Boolean(view.unread)}
					onClick={() => setView({ unread: true })}
				>
					Unread
					{unread > 0 ? (
						<span className="rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground tabular-nums leading-4">
							{formatCount(unread)}
						</span>
					) : null}
				</Segment>
			</fieldset>
			<InputGroup className="order-first h-9 w-full rounded-full sm:order-none sm:w-auto sm:min-w-52 sm:flex-1">
				<InputGroupAddon>
					<SearchIcon />
				</InputGroupAddon>
				<InputGroupInput
					aria-label="Search notifications"
					// One clear button (ours), not the browser's as well.
					className="[&::-webkit-search-cancel-button]:appearance-none"
					onChange={(e) => onSearch(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Escape" && search) {
							e.preventDefault();
							onSearch("");
						}
					}}
					placeholder="Search notifications"
					type="search"
					value={search}
				/>
				{search ? (
					<InputGroupAddon align="inline-end">
						<InputGroupButton
							aria-label="Clear search"
							onClick={() => onSearch("")}
							size="icon-xs"
						>
							<XIcon />
						</InputGroupButton>
					</InputGroupAddon>
				) : null}
			</InputGroup>
			<div className="ml-auto flex gap-2 sm:ml-0">
				<NativeSelect
					aria-label="Year"
					className="h-9 rounded-full pl-3.5"
					onChange={(e) =>
						setView({
							year: e.target.value ? Number(e.target.value) : undefined,
						})
					}
					value={view.year ? String(view.year) : ""}
				>
					<option value="">Any time</option>
					{(view.year && !years.includes(view.year)
						? [view.year, ...years]
						: years
					).map((y) => (
						<option key={y} value={y}>
							{y}
						</option>
					))}
				</NativeSelect>
				<NativeSelect
					aria-label="Sort"
					className="h-9 rounded-full pl-3.5"
					onChange={(e) =>
						setView({
							sort: e.target.value === "oldest" ? "oldest" : undefined,
						})
					}
					value={view.sort === "oldest" ? "oldest" : "newest"}
				>
					<option value="newest">Newest first</option>
					<option value="oldest">Oldest first</option>
				</NativeSelect>
			</div>
		</div>
	);
}

export function ResultCount({ summary }: { summary?: NotificationSummary }) {
	return (
		<p className="text-muted-foreground text-sm" role="status">
			{summary ? (
				<>
					<span className="font-medium text-foreground tabular-nums">
						<Num value={summary.total} />
					</span>{" "}
					{summary.total === 1 ? "notification" : "notifications"}
					{summary.unread > 0 ? (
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
				"flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm outline-none transition-colors",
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
				<span className="text-muted-foreground/70 text-xs tabular-nums">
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
				"flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-3 pl-1 text-sm outline-none transition-colors",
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

function Segment({
	active,
	children,
	onClick,
}: {
	active: boolean;
	children: ReactNode;
	onClick: () => void;
}) {
	return (
		<button
			aria-pressed={active}
			className={cn(
				"flex h-8 items-center gap-1.5 rounded-full px-3.5 font-medium text-sm outline-none transition-colors",
				"focus-visible:ring-2 focus-visible:ring-ring",
				active
					? "bg-background text-foreground shadow-sm"
					: "text-muted-foreground hover:text-foreground"
			)}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}
