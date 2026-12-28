"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { FiltersButton } from "./filters-button";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("./filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/**
 * A list's Filters button on a phone and the shared sheet from the bottom it
 * opens. The page keeps its filters in place from the size where they fit
 * and hides this from there (`className`, e.g. "md:hidden"); `children` are
 * the same filters laid out for the sheet. The filter state stays where the
 * page keeps it (the URL or page state), so the sheet only shows it.
 */
export function PhoneFilters({
	active,
	onClear,
	showLabel,
	className = "md:hidden",
	children,
}: {
	/** Filters that are on now, for "Filters (n)" and "Clear filters". */
	active: number;
	onClear: () => void;
	/** The sheet's close button, e.g. "Show 12 auctions". */
	showLabel: string;
	className?: string;
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	return (
		<>
			<FiltersButton
				active={active}
				className={className}
				onClick={() => setOpen(true)}
				open={open}
			/>
			{mounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={onClear}
					onOpenChange={setOpen}
					open={open}
					showLabel={showLabel}
				>
					<div className="flex flex-col gap-4 pb-2">{children}</div>
				</FilterSheet>
			) : null}
		</>
	);
}
