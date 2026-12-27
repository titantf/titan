"use client";

// What a profile features (#1430, #1613), in order: the top of
// featured-picker.tsx.
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowDownIcon,
	ArrowUpIcon,
	GripVerticalIcon,
	XIcon,
} from "lucide-react";
import { type ReactNode, useRef } from "react";

import { useRowDrag } from "@/hooks/use-row-drag";
import { moveItem } from "@/lib/mvm/reorder";

export interface FeaturedOption {
	/** The picture at the start of its row. */
	art: ReactNode;
	/** One short line under the name. */
	detail?: string;
	/** The heading it stands under. */
	group: string;
	id: string;
	label: string;
}

/** An option's name, with its short line. */
export function Words({ option }: { option: FeaturedOption }) {
	return (
		<span className="min-w-0 flex-1">
			<span className="block truncate font-medium text-sm">{option.label}</span>
			{option.detail ? (
				<span className="block truncate text-muted-foreground text-xs">
					{option.detail}
				</span>
			) : null}
		</span>
	);
}

/**
 * What is picked, in order: drag a row by its grip with a mouse or a finger, or
 * press its move buttons.
 */
export function Chosen({
	empty,
	onChange,
	picked,
}: {
	empty: string;
	onChange: (ids: string[], said: string, focus?: string) => void;
	picked: FeaturedOption[];
}) {
	const list = useRef<HTMLOListElement>(null);
	const ids = picked.map(({ id }) => id);
	const { drag, start } = useRowDrag(list, ids, (id, to) => {
		const from = ids.indexOf(id);
		onChange(
			moveItem(ids, from, to),
			`${picked[from]?.label} moved to ${to + 1} of ${ids.length}`
		);
	});
	const move = (option: FeaturedOption, from: number, to: number) => {
		const dir = to < from ? "up" : "down";
		// At the end of the list that button is off: keep focus on the other.
		const edge = to === 0 || to === ids.length - 1;
		const opposite = dir === "up" ? "down" : "up";
		onChange(
			moveItem(ids, from, to),
			`${option.label} moved to ${to + 1} of ${ids.length}`,
			`featured-${option.id}-${edge ? opposite : dir}`
		);
	};
	if (picked.length === 0) {
		return (
			<p className="rounded-xl bg-tint px-3 py-4 text-center text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	return (
		<ol
			aria-label="Picked, in order"
			className="relative grid grid-cols-1 gap-1.5"
			ref={list}
		>
			{picked.map((option, i) => (
				<li
					className={cn(
						"relative flex items-center gap-2 rounded-xl bg-muted py-1.5 pr-1.5",
						drag?.id === option.id && "z-10 shadow-lg"
					)}
					data-row={option.id}
					key={option.id}
					style={
						drag?.id === option.id
							? { transform: `translateY(${drag.dy}px)` }
							: undefined
					}
				>
					{/* The buttons beside it do the same by keyboard. */}
					<span
						aria-hidden="true"
						className="flex shrink-0 cursor-grab touch-none items-center gap-1 self-stretch pl-2 text-muted-foreground active:cursor-grabbing"
						onPointerDown={start(option.id)}
					>
						<GripVerticalIcon className="size-4" />
						<span className="w-4 text-xs tabular-nums">{i + 1}</span>
					</span>
					{option.art}
					<Words option={option} />
					<Button
						aria-label={`Move ${option.label} up`}
						disabled={i === 0}
						id={`featured-${option.id}-up`}
						onClick={() => move(option, i, i - 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowUpIcon />
					</Button>
					<Button
						aria-label={`Move ${option.label} down`}
						disabled={i === picked.length - 1}
						id={`featured-${option.id}-down`}
						onClick={() => move(option, i, i + 1)}
						size="icon-sm"
						variant="ghost"
					>
						<ArrowDownIcon />
					</Button>
					<Button
						aria-label={`Remove ${option.label}`}
						onClick={() =>
							onChange(
								ids.filter((id) => id !== option.id),
								`${option.label} removed`
							)
						}
						size="icon-sm"
						variant="ghost"
					>
						<XIcon />
					</Button>
				</li>
			))}
			{typeof drag?.line === "number" ? (
				<li
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
					style={{ top: drag.line }}
				/>
			) : null}
		</ol>
	);
}
