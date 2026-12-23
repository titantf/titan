"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useState } from "react";

import { formatNumber } from "@/lib/format";

import { chipsFold, foldAt, shownChips } from "./category-chips-model";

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
	lead,
	onChange,
}: CategoryChipsProps) {
	const [open, setOpen] = useState(false);
	const folded = foldAt(categories, counts, fold);
	const folds = chipsFold(categories.length, folded);
	const shown = shownChips(categories, category, open, folded);
	return (
		<div className={cn("flex-wrap gap-1.5", className)}>
			{lead}
			{shown.map((c) => {
				const count = counts?.[c];
				return (
					<Button
						aria-pressed={category === c}
						className={cn(category !== c && "text-muted-foreground")}
						key={c}
						onClick={() => onChange(c)}
						size="xs"
						variant={category === c ? "default" : "outline"}
					>
						{itemTypeName(c)}
						{count === undefined ? null : (
							<span className="tabular-nums opacity-70">
								{formatNumber(count)}
							</span>
						)}
					</Button>
				);
			})}
			{folds ? (
				<Button
					aria-expanded={open}
					onClick={() => setOpen((on) => !on)}
					size="xs"
					variant="ghost"
				>
					{open ? "Show less" : `Show all ${categories.length}`}
				</Button>
			) : null}
		</div>
	);
}
