"use client";

import { Input } from "@hype/ui/components/input";
import { ListReset } from "@hype/ui/components/list-reset";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef } from "react";

import { Num } from "@/components/core/num";
import { filterChipClass } from "@/components/site/filter-chip";

import type { SelectOption } from "../simple-select";
import { chipForKey, chipTabStop } from "./chip-keys";
import { useResets } from "./filter-resets";

/**
 * Search box with a clear button; Escape clears it too, and the keyboard stays
 * in the box. The caller debounces.
 */
export function SearchField({
	value,
	onChange,
	placeholder,
	label = "Search",
	autoFocus,
	className,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder: string;
	label?: string;
	/** Only where the search is all there is to do on the page. */
	autoFocus?: boolean;
	className?: string;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		// Never wider than the row: large text on a phone would push it off.
		<div className={cn("relative min-w-[min(14rem,100%)] flex-1", className)}>
			<SearchIcon
				aria-hidden
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label={label}
				autoFocus={autoFocus}
				className="h-10 text-ellipsis pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape" && value) {
						e.preventDefault();
						onChange("");
					}
				}}
				placeholder={placeholder}
				ref={input}
				type="search"
				value={value}
			/>
			{value ? (
				<button
					aria-label="Clear search"
					className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-tint-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() => {
						onChange("");
						// The button goes away with the text.
						input.current?.focus();
					}}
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
 * Arrow, Home and End keys in a radio group of buttons: the choice they go to
 * takes the keyboard and is picked, as native radio buttons do.
 */
export function pickByKey(
	event: KeyboardEvent<HTMLButtonElement>,
	index: number
) {
	const group = event.currentTarget.closest('[role="radiogroup"]');
	const choices = group?.querySelectorAll<HTMLElement>('[role="radio"]');
	const next = chipForKey(event.key, index, choices?.length ?? 1);
	const choice = next === null ? undefined : choices?.[next];
	if (!choice || event.altKey || event.ctrlKey || event.metaKey) {
		return;
	}
	event.preventDefault();
	choice.focus();
	choice.click();
}

/**
 * One-of-many filter as a row of chips (a radio group to assistive tech): one
 * Tab stop, and the arrow keys pick. Looks like the site's `FilterChip`.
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
	const tabStop = chipTabStop(options, value);
	return (
		<div
			aria-label={label}
			className={cn(
				// `relative` keeps the hidden words of the counts inside the scroller.
				"relative -mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-1 [scrollbar-width:none]",
				className
			)}
			role="radiogroup"
		>
			{options.map((o, index) => {
				const active = o.value === value;
				return (
					// biome-ignore lint/a11y/useSemanticElements: chips styled as buttons; a native radio cannot hold the count chip.
					<button
						aria-checked={active}
						className={filterChipClass(active)}
						key={o.value}
						onClick={() => onChange(o.value)}
						onKeyDown={(event) => pickByKey(event, index)}
						role="radio"
						tabIndex={index === tabStop ? 0 : -1}
						type="button"
					>
						{o.label}
						{o.count === undefined ? null : (
							<span
								className={cn(
									"text-xs tabular-nums",
									active ? "opacity-80" : "text-muted-foreground"
								)}
							>
								<Num value={o.count} />
							</span>
						)}
					</button>
				);
			})}
		</div>
	);
}

/** Reset, while the page's filters differ from their defaults (#1623). */
export function FilterReset() {
	const resets = useResets();
	return (
		<ListReset
			changed={resets.length > 0}
			onReset={() => {
				for (const reset of resets) {
					reset();
				}
			}}
		/>
	);
}

/** Filter row: search on the left, chips and buttons after it, and Reset. */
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
			<FilterReset />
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
		<div className="ml-auto flex max-w-full flex-wrap items-center gap-2">
			<span aria-hidden className="text-muted-foreground text-sm">
				{label}
			</span>
			<OptionSelect
				aria-label={label}
				className="w-fit"
				onValueChange={onChange}
				options={options}
				value={value}
			/>
		</div>
	);
}
