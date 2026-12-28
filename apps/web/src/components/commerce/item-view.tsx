"use client";

import { Button } from "@hype/ui/components/button";
import { SheetBody } from "@hype/ui/components/sheet-parts";
import { ArrowLeftIcon, StoreIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useRef } from "react";

import { SkeletonOf } from "@/components/site/skullet";

import { SAMPLE_ITEM_DETAIL } from "./commerce-sample";
import { ItemBody } from "./item-body";
import { shopItemHref } from "./shop-filters";
import { toastBought, useItemPurchase } from "./use-item-purchase";

/**
 * A shop item's card in place of a picker's own content, in the same window
 * (#1781): Back leads to the picker as it was, and so does buying the item.
 * A chunk of its own, opened by useItemView.
 */
export function ItemView({
	itemId,
	onBack,
	onSelect,
	sheet,
}: {
	itemId: string;
	onBack: () => void;
	/** Shows another rarity of the item. */
	onSelect: (itemId: string) => void;
	/** Inside a BottomSheet, which has a title and a scrolling body. */
	sheet: boolean;
}) {
	const back = useRef<HTMLButtonElement>(null);
	const buying = useItemPurchase(itemId, (res, _item, shown) => {
		toastBought(res);
		if (shown) {
			onBack();
		}
	});
	useEffect(() => {
		// The button that opened this is hidden now, and the list may have
		// been scrolled: start at the top, on Back.
		back.current?.focus({ preventScroll: true });
		back.current?.closest('[data-slot="dialog-content"]')?.scrollTo(0, 0);
	}, []);

	const bar = (
		<>
			<Button onClick={onBack} ref={back} size="sm" variant="ghost">
				<ArrowLeftIcon />
				Back
			</Button>
			{buying.item ? (
				<Button
					className="ml-auto"
					nativeButton={false}
					render={<Link href={shopItemHref(buying.item) as Route} />}
					size="sm"
					variant="outline"
				>
					<StoreIcon />
					View in shop
				</Button>
			) : null}
		</>
	);
	let card: ReactNode;
	if (buying.isError && !buying.item) {
		card = (
			<div className="space-y-3 py-6 text-center">
				<p className="text-muted-foreground text-sm">This item did not load.</p>
				<Button onClick={() => buying.refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	} else {
		card = (
			<SkeletonOf
				data={buying.isPending ? null : buying.item}
				label="Loading the item"
				sample={SAMPLE_ITEM_DETAIL}
			>
				{(item) => (
					<ItemBody
						buying={buying}
						heading={sheet ? "text" : "title"}
						item={item}
						// Another rarity starts on its picture again.
						key={item.id}
						onSelect={onSelect}
						share={false}
					/>
				)}
			</SkeletonOf>
		);
	}
	if (sheet) {
		return (
			<>
				<div className="flex shrink-0 items-center gap-2 px-4 pt-1">{bar}</div>
				<SheetBody className="px-4 pt-3 pb-4">{card}</SheetBody>
			</>
		);
	}
	return (
		<>
			{/* On a phone the drawer pins a "-header" on top (drawer-phone.css). */}
			<div
				className="flex items-center gap-2 sm:pr-8"
				data-item-view=""
				data-slot="item-view-header"
			>
				{bar}
			</div>
			{/* The drawer drops its bottom padding for a picker with a footer. */}
			<div className="max-sm:pb-4" data-item-view="">
				{card}
			</div>
		</>
	);
}
