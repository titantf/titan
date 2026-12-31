"use client";

// The second step of an Auto slot (#1772): every copy that would be slotted,
// with its own level and marks. A press on a tile leaves it out.
import type {
	AutoSlotCopy,
	AutoSlotPreview,
} from "@hype/contracts/collection-auto-slot";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { useMemo } from "react";

import { ItemGrid, ItemTile } from "@/components/items/item-tile";
import { formatNumber } from "@/lib/format";

import { type CopyGroup, copyLines, groupCopies } from "./auto-slot-model";

/** The check on a tile that is chosen. */
export function ChosenMark() {
	return (
		<span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-success text-background">
			<CheckIcon aria-hidden className="size-3" />
		</span>
	);
}

function CopyTile({
	copy,
	disabled,
	on,
	onToggle,
}: {
	copy: AutoSlotCopy;
	disabled: boolean;
	on: boolean;
	onToggle: (id: string) => void;
}) {
	const lines = copyLines(copy);
	return (
		<div className="w-20">
			<ItemTile
				badge={on ? <ChosenMark /> : null}
				className={on ? undefined : "opacity-40"}
				disabled={disabled}
				item={copy.item}
				note={[...lines, on ? "will be slotted" : "stays with you"].join(", ")}
				onClick={() => onToggle(copy.id)}
			/>
			{/* The tile's own label says the same to a screen reader. */}
			<p
				aria-hidden="true"
				className={cn(
					"mt-1 text-center text-muted-foreground text-xs tabular-nums leading-tight",
					on ? null : "line-through"
				)}
			>
				{lines.map((line) => (
					<span className="block" key={line}>
						{line}
					</span>
				))}
			</p>
		</div>
	);
}

function Group({
	disabled,
	group: { copies, missing, title },
	off,
	onToggle,
}: {
	disabled: boolean;
	group: CopyGroup;
	off: ReadonlySet<string>;
	onToggle: (id: string) => void;
}) {
	const used = copies.filter(({ id }) => !off.has(id)).length;
	return (
		<section aria-label={title} className="space-y-2">
			<div className="flex items-baseline justify-between gap-3 text-sm">
				<h3 className="font-medium">{title}</h3>
				<span className="text-muted-foreground text-xs tabular-nums">
					{formatNumber(used)} of {formatNumber(missing)} missing
				</span>
			</div>
			<ItemGrid>
				{copies.map((copy) => (
					<CopyTile
						copy={copy}
						disabled={disabled}
						key={copy.id}
						on={!off.has(copy.id)}
						onToggle={onToggle}
					/>
				))}
			</ItemGrid>
		</section>
	);
}

export function AutoSlotCopies({
	disabled,
	off,
	onToggle,
	preview,
}: {
	disabled: boolean;
	off: ReadonlySet<string>;
	onToggle: (id: string) => void;
	preview: AutoSlotPreview;
}) {
	const groups = useMemo(() => groupCopies(preview), [preview]);
	return (
		<div className="space-y-4 p-1 md:max-h-[45vh] md:overflow-y-auto">
			{groups.map((group) => (
				<Group
					disabled={disabled}
					group={group}
					key={group.key}
					off={off}
					onToggle={onToggle}
				/>
			))}
		</div>
	);
}
