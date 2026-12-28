"use client";

// The copies behind a grouped tile (#1624): each with what sets it apart. A
// copy opens the item window, where it is used, sold or equipped.
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ChevronRightIcon } from "lucide-react";
import { useEffect } from "react";
import { ItemGridSkeleton, ItemTile } from "@/components/items/item-tile";
import { UnusualEffectLine } from "@/components/items/unusual-look";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { formatNumber } from "@/lib/format";
import { qualityTextColor } from "@/lib/name-color";
import { copyFacts } from "./copy-facts";
import { copiesView, type GridView } from "./grid-view";
import { ItemFullName } from "./item-full-name";
import type { InventoryRow } from "./types";
import { rowsOf, useItemPages } from "./use-item-pages";

function CopyRow({ copy, onPick }: { copy: InventoryRow; onPick: () => void }) {
	const t = useT();
	const [title, ...rest] = copyFacts(copy);
	return (
		<li>
			<button
				className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onPick}
				type="button"
			>
				{/* Drawn as in the grid; the lines beside it say the same. */}
				<span aria-hidden className="shrink-0">
					<ItemTile
						favourite={copy.favourite}
						item={copy}
						preview={false}
						size="sm"
						tooltip={false}
					/>
				</span>
				<span className="min-w-0 flex-1">
					<span className="block font-medium tabular-nums">{title}</span>
					{rest.length > 0 ? (
						<span className="block text-muted-foreground text-xs tabular-nums">
							{rest.join(" · ")}
						</span>
					) : null}
					{copy.unseen ? <span className="sr-only">{t("New")}</span> : null}
				</span>
				<ChevronRightIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</button>
		</li>
	);
}

export function ItemCopiesDialog({
	item,
	onDismiss,
	onGone,
	onPick,
	open,
	user,
	view,
}: {
	/** The grouped row; stays while the window closes. */
	item: InventoryRow;
	/** The player closes the window. */
	onDismiss: () => void;
	/** No copy is left to list. */
	onGone: () => void;
	onPick: (copy: InventoryRow) => void;
	open: boolean;
	user: string;
	/** The grid's view: its filters hold here too. */
	view: GridView;
}) {
	const t = useT();
	const query = useItemPages(
		user,
		copiesView(view, item.itemId, {
			shiny: item.shiny,
			unusual: item.unusual,
			wrapped: Boolean(item.wrap),
		}),
		true
	);
	const copies = rowsOf(query.data?.pages);
	const total = query.data?.pages[0]?.total;
	// The last copy was sold, used up or given away: nothing left to list.
	const gone = total === 0;
	useEffect(() => {
		if (gone) {
			onGone();
		}
	}, [gone, onGone]);
	return (
		<Dialog
			onOpenChange={(next) => (next ? null : onDismiss())}
			open={open && !gone}
		>
			<DialogContent className="flex flex-col sm:max-w-md">
				<DialogHeader>
					<DialogTitle
						className="pr-8"
						style={{ color: qualityTextColor(item.quality) }}
					>
						{item.wrap ? `${PRESENT_NAME}: ` : null}
						{/* The level a copy shows is that copy's own. */}
						<ItemFullName item={{ ...item, styles: null }} />
					</DialogTitle>
					<UnusualEffectLine unusual={item.unusual} />
					<DialogDescription>
						{(total ?? item.count) === 1
							? t("{count} copy. Pick one to see what you can do with it.", {
									count: formatNumber(total ?? item.count),
								})
							: t("{count} copies. Pick one to see what you can do with it.", {
									count: formatNumber(total ?? item.count),
								})}
					</DialogDescription>
				</DialogHeader>
				<div className="-mx-2 min-h-0 overflow-y-auto overscroll-contain md:max-h-[min(60dvh,30rem)]">
					<QueryState
						empty={null}
						error={firstLoadError(query)}
						errorTitle={t("Couldn't load the copies")}
						isEmpty={copies.length === 0}
						loading={query.isPending}
						onRetry={() => query.refetch()}
						skeleton={
							<ItemGridSkeleton
								count={4}
								label={t("Loading {name}", { name: item.name })}
							/>
						}
					>
						<ul>
							{copies.map((copy) => (
								<CopyRow
									copy={copy}
									key={copy.id}
									onPick={() => onPick(copy)}
								/>
							))}
						</ul>
						<InfiniteEnd
							inPanel
							noun="copies"
							query={query}
							skeletonClassName="h-16 rounded-lg"
						/>
					</QueryState>
				</div>
			</DialogContent>
		</Dialog>
	);
}
