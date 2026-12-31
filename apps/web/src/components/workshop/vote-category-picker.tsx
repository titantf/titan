"use client";

import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { useId } from "react";

import { VOTE_CATEGORIES } from "./shared";
import type { VoteCategory } from "./types";

/** The vote form's category (#399): one of three, "None" to start with. */
export function VoteCategoryPicker({
	onChange,
	value,
}: {
	onChange: (value: VoteCategory) => void;
	value: VoteCategory;
}) {
	const label = useId();
	const hint = useId();
	return (
		<div className="grid gap-2">
			<span className="font-medium text-sm leading-none" id={label}>
				Category
			</span>
			<ToggleGroup
				aria-describedby={hint}
				aria-labelledby={label}
				className="flex-wrap"
				onValueChange={(next) => {
					// Pressing the picked one again leaves it picked.
					const picked = VOTE_CATEGORIES.find((c) => c.value === next[0]);
					if (picked) {
						onChange(picked.value);
					}
				}}
				value={[value]}
				variant="outline"
			>
				{VOTE_CATEGORIES.map((c) => (
					<ToggleGroupItem key={c.value} value={c.value}>
						{c.label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<p className="text-muted-foreground text-xs" id={hint}>
				Is your vote about a bug or a suggestion?
			</p>
		</div>
	);
}
