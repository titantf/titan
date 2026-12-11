"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	SearchIcon,
	XIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { formatNumber } from "@/lib/format";
import type { SelectOption } from "../simple-select";
import { SimpleSelect } from "../simple-select";

/** Search box with a clear button. The caller debounces. */
export function SearchField({
	value,
	onChange,
	placeholder,
	label = "Search",
	className,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder: string;
	label?: string;
	className?: string;
}) {
	return (
		<div className={cn("relative min-w-56 flex-1", className)}>
			<SearchIcon
				aria-hidden
				className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
			/>
			<Input
				aria-label={label}
				className="h-10 pr-9 pl-9"
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				type="search"
				value={value}
			/>
			{value ? (
				<button
					aria-label="Clear search"
					className="text-muted-foreground hover:bg-tint-strong hover:text-foreground absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full"
					onClick={() => onChange("")}
					type="button"
				>
					<XIcon aria-hidden className="size-3.5" />
				</button>
			) : null}
		</div>
	);
}

export interface FilterOption<T extends string> {
	/** Shown after the label when given (e.g. open requests). */
	count?: number;
	label: string;
	value: T;
}

/**
 * One-of-many filter as a row of chips (a radio group to assistive tech).
 * Scrolls sideways on a phone instead of wrapping into a tall block.
 */
export function FilterChips<T extends string>({
	label,
	value,
	onChange,
	options,
	className,
}: {
	label: string;
	value: T;
	onChange: (value: T) => void;
	options: readonly FilterOption<T>[];
	className?: string;
}) {
	return (
		<div
			aria-label={label}
			className={cn(
				"-mx-1 flex max-w-full [scrollbar-width:none] gap-1 overflow-x-auto px-1 py-1",
				className
			)}
			role="radiogroup"
		>
			{options.map((o) => {
				const active = o.value === value;
				return (
					// biome-ignore lint/a11y/useSemanticElements: chips styled as buttons; a native radio cannot hold the count chip.
					<button
						aria-checked={active}
						className={cn(
							"focus-visible:ring-ring flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2",
							active
								? "bg-foreground text-background"
								: "bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground"
						)}
						key={o.value}
						onClick={() => onChange(o.value)}
						role="radio"
						type="button"
					>
						{o.label}
						{o.count === undefined ? null : (
							<span
								className={cn(
									"rounded-full px-1.5 text-xs tabular-nums",
									active ? "bg-background/20" : "bg-tint-strong"
								)}
							>
								{formatNumber(o.count)}
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}

/** Filter row: search on the left, chips and buttons after it. */
export function FilterBar({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}
		>
			{children}
		</div>
	);
}

/** "1 to 25 of 1,204 players" with previous and next. Hidden when there is one page and nothing to count. */
export function Pager({
	page,
	pages,
	total,
	limit,
	noun,
	onPage,
}: {
	page: number;
	pages: number;
	total: number;
	limit: number;
	/** Singular noun: "player". */
	noun: string;
	onPage: (page: number) => void;
}) {
	if (total === 0) {
		return null;
	}
	const from = (page - 1) * limit + 1;
	const to = Math.min(total, page * limit);
	return (
		<div className="text-muted-foreground flex items-center justify-between gap-3 text-sm">
			<span className="tabular-nums">
				{formatNumber(from)} to {formatNumber(to)} of {formatNumber(total)}{" "}
				{total === 1 ? noun : `${noun}s`}
			</span>
			{pages > 1 ? (
				<div className="flex items-center gap-1">
					<Button
						aria-label="Previous page"
						disabled={page <= 1}
						onClick={() => onPage(Math.max(1, page - 1))}
						size="icon-sm"
						variant="secondary"
					>
						<ChevronLeftIcon />
					</Button>
					<span className="px-1 tabular-nums">
						{page} / {pages}
					</span>
					<Button
						aria-label="Next page"
						disabled={page >= pages}
						onClick={() => onPage(page + 1)}
						size="icon-sm"
						variant="secondary"
					>
						<ChevronRightIcon />
					</Button>
				</div>
			) : null}
		</div>
	);
}

/**
 * "Sort: Newest first" as a select, the same on every staff list. Put it at
 * the right end of the `FilterBar`. Keep the value in the URL (`sort`), and
 * leave the default out of the address.
 */
export function SortSelect<T extends string>({
	value,
	onChange,
	options,
	label = "Sort",
}: {
	value: T;
	onChange: (value: T) => void;
	options: readonly SelectOption<T>[];
	label?: string;
}) {
	return (
		<div className="ml-auto flex shrink-0 items-center gap-2">
			<span aria-hidden className="text-muted-foreground text-sm">
				{label}
			</span>
			<SimpleSelect
				aria-label={label}
				onChange={onChange}
				options={options}
				value={value}
			/>
		</div>
	);
}
