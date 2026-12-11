"use client";

// One side of Outpost's slot page: a grid of slots, the filled ones first,
// every empty one a button that opens the picker for this side.

import { PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { slotCount } from "./post-draft";

/** A filled slot: what is in it, and the button that takes it out again. */
export function Slot({
	children,
	name,
	onRemove,
}: {
	children: ReactNode;
	/** What is in the slot, for the remove button's name. */
	name: string;
	onRemove: () => void;
}) {
	return (
		<li className="relative flex min-w-0 items-center">
			{children}
			<button
				aria-label={`Remove ${name}`}
				className="bg-foreground text-background focus-visible:ring-ring absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full outline-none focus-visible:ring-3"
				onClick={onRemove}
				type="button"
			>
				<XIcon aria-hidden className="size-3" />
			</button>
		</li>
	);
}

export function SlotGrid({
	addLabel,
	children,
	filled,
	max,
	onAdd,
	title,
}: {
	/** The name of an empty slot's button: "Add an item you have". */
	addLabel: string;
	/** The filled slots, as `Slot`s. */
	children: ReactNode;
	filled: number;
	max: number;
	onAdd: () => void;
	title: string;
}) {
	const empty = Math.max(0, slotCount(filled, max) - filled);
	const keys = Array.from({ length: empty }, (_, n) => `empty-${n}`);
	return (
		<section aria-label={title} className="min-w-0 flex-1 space-y-2">
			<h3 className="font-display text-lg leading-none font-extrabold uppercase">
				{title}
			</h3>
			<ul className="grid max-w-[19.5rem] grid-cols-4 gap-2">
				{children}
				{keys.map((key) => (
					<li key={key}>
						<button
							aria-label={addLabel}
							className="bg-muted text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring flex aspect-square w-full items-center justify-center rounded-[min(16%,15px)] transition-colors outline-none focus-visible:ring-3"
							onClick={onAdd}
							type="button"
						>
							<PlusIcon aria-hidden className="size-5" />
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}
