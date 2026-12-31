"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";

import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { ItemTile } from "@/components/items/item-tile";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { PetBrief } from "@/components/pets/pet-brief";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import type { BoxContent, Mysterybox, MysteryboxDetail } from "./types";
import { MARKET_KEY } from "./use-market-action";

/** The bundle to buy, and how worn its weapons were on this page. */
export interface BundlePurchase {
	id: string;
	wear: { id: string; percent: number }[];
}

/** Which bundle was open while the player got credits for it (#2057). */
export const BUNDLE_PLACE = "market-bundle";

/** What the page shows of the wear of a bundle's weapons, sent with the purchase. */
const wearShown = (contents: BoxContent[]) =>
	contents.flatMap(({ id, item }) =>
		item?.wear ? [{ id, percent: item.wear.percent }] : []
	);

/** Every item of a bundle with its full name; its picture opens the preview card. */
export function BundleItems({ contents }: { contents: BoxContent[] }) {
	const t = useT();
	return (
		<ul className="grid gap-1.5 sm:grid-cols-2">
			{contents.map(({ id, item }) => (
				<li
					className="flex min-w-0 items-center gap-2.5 rounded-lg bg-muted/40 p-1.5 pr-2.5"
					key={id}
				>
					<ItemTile item={item} size={48} />
					<div className="min-w-0 text-sm">
						<p className="line-clamp-2 font-medium">
							{item ? <ItemFullName item={item} /> : t("Item")}
						</p>
						{item?.type ? (
							<p className="truncate text-muted-foreground text-xs">
								{item.type}
							</p>
						) : null}
						{item ? (
							<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={item} />
						) : null}
						<PetBrief pet={item?.pet} />
					</div>
				</li>
			))}
		</ul>
	);
}

/**
 * One bundle: every item in it, and the price. This is the last step before a
 * purchase, so "Buy" waits until all the items are on screen.
 */
export function BundleDialog({
	box,
	buying,
	credits,
	onBuy,
	onOpenChange,
}: {
	/** Null: closed. */
	box: Mysterybox | null;
	buying: boolean;
	/** The viewer's balance in cents; null: this viewer cannot buy it. */
	credits: number | null;
	onBuy: (purchase: BundlePurchase) => void;
	onOpenChange: (open: boolean) => void;
}) {
	const t = useT();
	const id = box?.id ?? "";
	const query = useQuery({
		enabled: box !== null,
		queryFn: () => api.get<MysteryboxDetail>(`/api/market/mysteryboxes/${id}`),
		queryKey: [...MARKET_KEY, "mysteryboxes", "one", id],
	});
	const contents = query.data?.contents ?? [];
	const missing = box !== null && credits !== null ? box.price - credits : 0;
	return (
		<Dialog onOpenChange={onOpenChange} open={box !== null}>
			<DialogContent className="sm:max-w-2xl">
				{box ? (
					<>
						<DialogHeader>
							<DialogTitle className="break-words pr-6">{box.name}</DialogTitle>
							<DialogDescription>
								{countLabel(box.itemCount, "item")} from {box.seller.name}, sold
								together for{" "}
								<CurrencyAmount amount={box.price} currency="credits" />.
							</DialogDescription>
						</DialogHeader>
						<div className="-mx-1 max-h-[min(55dvh,32rem)] overflow-y-auto px-1 max-md:max-h-none max-md:shrink-0 max-md:overflow-visible">
							<QueryState
								empty={
									<p className="py-6 text-center text-muted-foreground text-sm">
										{t("This bundle is not for sale any more.")}
									</p>
								}
								error={firstLoadError(query)}
								errorTitle={t("Couldn't load the items")}
								isEmpty={query.isSuccess && contents.length === 0}
								loading={query.isPending}
								onRetry={() => query.refetch()}
								skeleton={
									<div className="grid gap-1.5 sm:grid-cols-2">
										<SkeletonList
											className="h-15"
											count={Math.min(box.itemCount, 10)}
										/>
									</div>
								}
							>
								<BundleItems contents={contents} />
							</QueryState>
						</div>
						{missing > 0 ? (
							<MissingNote
								amount={missing}
								className="text-muted-foreground text-sm sm:text-right"
								currency="credits"
							/>
						) : null}
						<DialogFooter>
							<Button onClick={() => onOpenChange(false)} variant="outline">
								{t("Close")}
							</Button>
							{missing > 0 ? (
								<GetCurrencyButton
									amount={missing}
									currency="credits"
									keep={{ choices: { id: box.id }, place: BUNDLE_PLACE }}
								/>
							) : null}
							{credits === null || missing > 0 ? null : (
								<Button
									busy={buying}
									disabled={contents.length === 0}
									onClick={() =>
										onBuy({ id: box.id, wear: wearShown(contents) })
									}
								>
									Buy for{" "}
									<CurrencyAmount amount={box.price} currency="credits" />
								</Button>
							)}
						</DialogFooter>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
