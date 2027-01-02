"use client";

// One slot of a loadout as a card: its picture, its name, what is in it and the
// other classes that have the same. The TF2 slots (./loadout-slots) and the
// Backbling next to them (#7004) are this card.

import type { TfClass } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { PictureLabel } from "@/components/core/picture-label";

import { ClassPortrait } from "./class-picker";
import { RandomBadge } from "./random-tile";

/** As many faces as fit under a slot; the rest is a number. */
const FACES = 4;

/** The other classes that wear the same item, small. */
export function ClassFaces({ classes }: { classes: readonly TfClass[] }) {
	const shown = classes.length > FACES + 1 ? classes.slice(0, FACES) : classes;
	const rest = classes.length - shown.length;
	return (
		<span aria-hidden className="flex flex-wrap items-center gap-0.5">
			{shown.map((cls) => (
				<span className="h-5 w-4 overflow-hidden rounded-sm bg-tint" key={cls}>
					<ClassPortrait cls={cls} />
				</span>
			))}
			{rest > 0 ? (
				<span className="text-[11px] text-muted-foreground tabular-nums">
					+{rest}
				</span>
			) : null}
		</span>
	);
}

/** Next to the merc it stands on his backdrop, so it has a ground of its own. */
const BESIDE =
	"pointer-events-auto gap-1 bg-background p-1 text-foreground hover:bg-[color-mix(in_oklab,var(--background),var(--foreground)_10%)] aria-pressed:ring-3 aria-pressed:ring-foreground sm:p-1.5";
const ALONE = "gap-1.5 p-1.5 hover:bg-accent aria-pressed:bg-brand/15";

export function SlotCard({
	alsoOn = [],
	beside = false,
	item,
	itemStyle,
	label,
	mark,
	name,
	note,
	onOpen,
	open,
	picture,
	random,
}: {
	/** The other classes that have the same item. */
	alsoOn?: readonly TfClass[];
	/** It stands next to the merc (LoadoutStage). */
	beside?: boolean;
	/** What is in it, by name. */
	item: string;
	itemStyle?: CSSProperties;
	/** All of it in words, for screen readers. */
	label: string;
	/** In the corner of the picture. */
	mark?: ReactNode;
	/** The slot. */
	name: string;
	/** Under the name of the item. */
	note?: ReactNode;
	onOpen: () => void;
	/** The slot open in the backpack; undefined where a card is never marked. */
	open?: boolean;
	picture: ReactNode;
	/** It holds a random item. */
	random: boolean;
}) {
	return (
		<button
			aria-pressed={open}
			className={cn(
				"group/slot flex w-full min-w-0 flex-col rounded-xl text-left outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
				beside ? BESIDE : ALONE
			)}
			onClick={onOpen}
			type="button"
		>
			<PictureLabel label={label}>
				<span className="relative block">
					{picture}
					{random ? <RandomBadge /> : null}
					{mark ? (
						<span className="absolute top-1 left-1 rounded-md bg-foreground px-1.5 py-0.5 font-semibold text-[10px] text-background leading-none">
							{mark}
						</span>
					) : null}
				</span>
				<span className="min-w-0">
					<span className="block truncate font-medium text-[11px] text-muted-foreground uppercase tracking-wide group-aria-pressed/slot:text-brand-text">
						{name}
					</span>
					<span
						className={cn(
							"line-clamp-3 break-words font-medium leading-tight lg:line-clamp-2",
							beside ? "text-xs" : "text-sm"
						)}
						style={itemStyle}
					>
						{item}
					</span>
					{note}
				</span>
				{alsoOn.length > 0 ? <ClassFaces classes={alsoOn} /> : null}
			</PictureLabel>
		</button>
	);
}
