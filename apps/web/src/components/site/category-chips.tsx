"use client";

import { typeFilterName } from "@hype/contracts/item-type-filter";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";

import { FilterChip } from "@/components/site/filter-chip";

import {
	type ChipGroup,
	chipGroups,
	chipsFold,
	foldAt,
	shownChips,
} from "./category-chips-model";

interface CategoryChipsProps {
	/** Every category, "Any" first. */
	categories: readonly string[];
	/** The chosen category; "" when none is (the shop's Favourites). */
	category: string;
	/** Display and spacing of the row, e.g. "hidden md:flex". */
	className?: string;
	/** How many items each category lists; those with none belong last. */
	counts?: Readonly<Record<string, number>>;
	/**
	 * Fold a long row behind "Show all". Off in the phone filter sheet, where
	 * only the categories with nothing in them fold.
	 */
	fold?: boolean;
	/** Headings for the full list; the folded row has none (the shop, #1972). */
	groups?: readonly ChipGroup[];
	/** A chip before the categories (the shop's Favourites). */
	lead?: ReactNode;
	onChange: (category: string) => void;
}

/**
 * Item category chips, shared by the shop and the inventory: they wrap, and a
 * long row folds to its first chips with "Show all" / "Show less" (#1158).
 */
export function CategoryChips({
	categories,
	category,
	className,
	counts,
	fold = true,
	groups,
	lead,
	onChange,
}: CategoryChipsProps) {
	const [open, setOpen] = useState(false);
	const folded = foldAt(categories, counts, fold);
	const folds = chipsFold(categories.length, folded);
	const shown = shownChips(categories, category, open, folded);
	const chip = (c: string) => (
		<FilterChip
			count={counts?.[c]}
			key={c}
			onClick={() => onChange(c)}
			pressed={category === c}
			size="sm"
		>
			{typeFilterName(c)}
		</FilterChip>
	);
	const toggle = folds ? (
		<Button
			aria-expanded={open}
			onClick={() => setOpen((on) => !on)}
			size="xs"
			variant="ghost"
		>
			{open ? "Show less" : `Show all ${categories.length}`}
		</Button>
	) : null;
	if (groups) {
		// One layout for the folded and the full list: "Show all" stays the same
		// button, so a press from the keyboard keeps the focus on it.
		const [first, ...rest] =
			shown.length === categories.length
				? chipGroups(categories, groups)
				: [{ categories: shown, label: "" }];
		return (
			<div className={cn("flex-col gap-3", className)}>
				<div className="flex flex-wrap gap-1.5">
					{lead}
					{first?.categories.map(chip)}
					{toggle}
				</div>
				{rest.length > 0 ? (
					<div className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
						{rest.map(({ categories: own, label }) => (
							<div className="space-y-1.5" key={label}>
								<p className="font-medium text-muted-foreground text-xs">
									{label}
								</p>
								<div className="flex flex-wrap gap-1.5">{own.map(chip)}</div>
							</div>
						))}
					</div>
				) : null}
			</div>
		);
	}
	return (
		<div className={cn("flex-wrap gap-1.5", className)}>
			{lead}
			{shown.map(chip)}
			{toggle}
		</div>
	);
}
