"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** On a phone: the Filters button beside the sort, opening the filters in the shared sheet. */
export function FilterSheetButton({
	active,
	children,
	onClear,
	showLabel,
}: {
	/** Filters that are on now. */
	active: number;
	children: ReactNode;
	onClear: () => void;
	showLabel: string;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	return (
		<>
			<FiltersButton
				active={active}
				className="md:hidden"
				onClick={() => setOpen(true)}
			/>
			{mounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={onClear}
					onOpenChange={setOpen}
					open={open}
					showLabel={showLabel}
				>
					<div className="flex flex-col gap-3 pb-2">{children}</div>
				</FilterSheet>
			) : null}
		</>
	);
}
