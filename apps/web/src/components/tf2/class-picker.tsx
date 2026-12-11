"use client";

// The nine classes in TF2's order. One is always picked.

import type { TfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

import { Choice } from "./choice";
import { CLASSES } from "./classes";

/** A class as a choice: its name in the display face. The loadout Browse
 * filter offers the same nine, with "All" before them. */
export const CLASS_CHOICE =
	"h-10 truncate px-1 font-display font-extrabold text-[15px] uppercase";

export function ClassPicker({
	at,
	className,
	onPick,
}: {
	at: TfClass;
	className?: string;
	onPick: (cls: TfClass) => void;
}) {
	return (
		<fieldset
			aria-label="Class"
			className={cn(
				"grid min-w-0 grid-cols-3 gap-1.5 sm:grid-cols-9",
				className
			)}
		>
			{CLASSES.map((entry) => (
				<Choice
					className={CLASS_CHOICE}
					key={entry.id}
					on={entry.id === at}
					onClick={() => onPick(entry.id)}
				>
					{entry.name}
				</Choice>
			))}
		</fieldset>
	);
}
