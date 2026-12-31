"use client";

// The list of copies every tool item's picker shows: Paint Cans (#1357) and
// the Title Resizer (#1676). A row is the copy's picture, its words, and what
// the tool already did to it.
import type { InventoryRow } from "@hype/contracts/inventory";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ItemTile } from "@/components/items/item-tile";
import {
	inColour,
	paintedKind,
	shownWords,
} from "@/components/paint/paint-look";
import { qualityTextColor } from "@/lib/name-color";

import type { ToolTargets } from "./use-tool-targets";

/** One copy to use the tool on. */
function TargetRow({
	row,
	spec,
	active,
	mark,
	onPick,
}: {
	row: InventoryRow;
	/** The colour or gradient its picture is drawn in. */
	spec: string;
	active: boolean;
	/** What the tool did to it before, null when nothing. */
	mark: ReactNode;
	onPick: () => void;
}) {
	return (
		<button
			aria-pressed={active}
			className={cn(
				"flex w-full items-center gap-3 rounded-lg p-1.5 pe-3 text-start outline-none transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring",
				active && "bg-muted shadow-[inset_0_0_0_1.5px_var(--brand)]"
			)}
			onClick={onPick}
			type="button"
		>
			<ItemTile
				beside="name and quality"
				item={inColour(row, spec)}
				preview={false}
				size={48}
				tooltip={false}
			/>
			<span className="grid min-w-0 flex-1 gap-0.5">
				<span className="truncate font-medium text-sm">
					{shownWords(row.name)}
				</span>
				<span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
					<span style={{ color: qualityTextColor(row.quality) }}>
						{row.quality}
					</span>
					<span aria-hidden>·</span>
					<span>{paintedKind(row.type)}</span>
					{mark ? (
						<>
							<span aria-hidden>·</span>
							{mark}
						</>
					) : null}
				</span>
			</span>
			{active ? (
				<CheckIcon aria-hidden className="size-4 shrink-0 text-brand-text" />
			) : null}
		</button>
	);
}

/** The loading, failed and empty states of the list. */
function ListState({ query, words }: { query: ToolTargets; words: string }) {
	if (query.isPending) {
		return Array.from({ length: 3 }, (_, i) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
			<Skeleton className="h-14 w-full" key={i} />
		));
	}
	if (query.isLoadingError) {
		return (
			<p className="px-1 py-2 text-destructive text-sm">
				Your {words} did not load.{" "}
				<button
					className="underline underline-offset-2"
					onClick={() => query.refetch()}
					type="button"
				>
					Try again
				</button>
			</p>
		);
	}
	if (query.data?.length === 0) {
		return (
			<p className="px-1 py-2 text-muted-foreground text-sm">
				You own no {words}.
			</p>
		);
	}
	return null;
}

/** The copies to pick from. It scrolls by itself, but not in a phone's drawer. */
export function ToolTargetList({
	query,
	words,
	target,
	markOf,
	onPick,
	specOf,
}: {
	query: ToolTargets;
	/** What they are, in the plural: "titles". */
	words: string;
	target: InventoryRow | null;
	markOf: (row: InventoryRow) => ReactNode;
	onPick: (id: string) => void;
	specOf: (row: InventoryRow, active: boolean) => string;
}) {
	return (
		<fieldset
			aria-label={`Your ${words}`}
			className="m-0 grid max-h-64 min-w-0 gap-1 overflow-y-auto overscroll-contain rounded-lg border-0 p-0 max-md:max-h-none"
		>
			<ListState query={query} words={words} />
			{query.data?.map((row) => {
				const active = row.id === target?.id;
				return (
					<TargetRow
						active={active}
						key={row.id}
						mark={markOf(row)}
						onPick={() => onPick(row.id)}
						row={row}
						spec={specOf(row, active)}
					/>
				);
			})}
		</fieldset>
	);
}
