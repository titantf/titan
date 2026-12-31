"use client";

// The rows of your own wishlist (#4987): dragged by their grip or moved with
// the arrow keys on it, with a note, Buy and Remove.
import type { Wish } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { GripVerticalIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { shopItemHref } from "@/components/commerce/shop-filters";
import { ShopPrice } from "@/components/commerce/shop-price";
import {
	SALE_BLOCK_TEXT,
	useSaleBlock,
} from "@/components/commerce/use-sale-block";
import { useRowDrag } from "@/hooks/use-row-drag";
import { keyPlace, moveItem } from "@/lib/mvm/reorder";
import { TAP_AREA } from "@/lib/tap-area";

import { useOrderWishes, useRemoveWish } from "./use-own-wishlist";
import { WishNoteDialog } from "./wish-note-dialog";
import {
	BookChip,
	howToGetHref,
	SaleChip,
	WISH_ACTION,
	WISH_ICON,
	WishEntry,
} from "./wish-parts";

const gripId = (id: string) => `wish-grip-${id}`;

/** Buy it in the shop, why you cannot now, or where it comes from. */
function GetButton({ first, wish }: { first: boolean; wish: Wish }) {
	const { item, shop } = wish;
	const block = useSaleBlock(shop?.saleRules);
	return shop ? (
		<Button
			className={WISH_ACTION}
			nativeButton={false}
			render={<Link href={shopItemHref(item) as Route} />}
			variant={first && !block ? "default" : "secondary"}
		>
			{block ? (
				SALE_BLOCK_TEXT[block]
			) : (
				<>
					Buy <ShopPrice amount={shop.salePrice} currency={shop.currency} />
				</>
			)}
		</Button>
	) : (
		<Button
			className={WISH_ACTION}
			nativeButton={false}
			render={<Link href={howToGetHref(item)} />}
			variant="secondary"
		>
			How to get it
		</Button>
	);
}

export function OwnWishRows({ items }: { items: readonly Wish[] }) {
	const list = useRef<HTMLOListElement>(null);
	const ids = items.map(({ item }) => item.id);
	const order = ids.join();
	const reorder = useOrderWishes();
	const remove = useRemoveWish();
	const [said, setSaid] = useState("");
	const [noted, setNoted] = useState<string | null>(null);
	// A row that moved is a new element: its grip gets the focus back.
	const refocus = useRef<{ id: string; order: string } | null>(null);
	useEffect(() => {
		if (refocus.current?.order === order) {
			document.getElementById(gripId(refocus.current.id))?.focus();
			refocus.current = null;
		}
	}, [order]);

	const move = (id: string, to: number) => {
		const from = ids.indexOf(id);
		const next = moveItem(ids, from, to);
		reorder.mutate(next);
		setSaid(`${items[from]?.item.name} moved to ${to + 1} of ${ids.length}`);
		return next;
	};
	const { drag, start } = useRowDrag(list, ids, move, true);
	const onKey = (event: KeyboardEvent, id: string, at: number) => {
		const to = keyPlace(event.key, at, ids.length);
		if (to === null) {
			return;
		}
		event.preventDefault();
		if (to !== at) {
			refocus.current = { id, order: move(id, to).join() };
		}
	};
	const open = items.find(({ item }) => item.id === noted);

	return (
		<>
			<p className="sr-only" role="status">
				{said}
			</p>
			<ol
				aria-label="Your wishlist, most wanted first"
				className="relative grid grid-cols-1 gap-2"
				ref={list}
			>
				{items.map((wish, i) => {
					const { id, name } = wish.item;
					return (
						<WishEntry
							actions={
								<>
									<GetButton first={i === 0} wish={wish} />
									<Button
										aria-label={`Note on ${name}`}
										className={WISH_ICON}
										onClick={() => setNoted(id)}
										size="icon"
										title="Edit the note"
										variant="ghost"
									>
										<PencilIcon />
									</Button>
									<Button
										aria-label={`Remove ${name}`}
										className={WISH_ICON}
										onClick={(event) => {
											keepFocusNear(event);
											remove.mutate({ ids, wish });
										}}
										size="icon"
										title="Remove from wishlist"
										variant="ghost"
									>
										<XIcon />
									</Button>
								</>
							}
							chips={
								<>
									<SaleChip shop={wish.shop} />
									{wish.fillsBook ? <BookChip>Fills your book</BookChip> : null}
								</>
							}
							dy={drag?.id === id ? drag.dy : null}
							grip={
								ids.length > 1 ? (
									<button
										aria-label={`Move ${name}, now ${i + 1} of ${ids.length}`}
										className={cn(
											"grid h-8 w-5 cursor-grab touch-none place-items-center rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
											TAP_AREA
										)}
										id={gripId(id)}
										onKeyDown={(event) => onKey(event, id, i)}
										onPointerDown={start(id)}
										// Else the first row pulled down refreshes the page too.
										onTouchStart={(event) => event.stopPropagation()}
										type="button"
									>
										<GripVerticalIcon className="size-4" />
									</button>
								) : null
							}
							key={id}
							place={i + 1}
							wish={wish}
						/>
					);
				})}
				{typeof drag?.line === "number" ? (
					<li
						aria-hidden="true"
						className="pointer-events-none absolute inset-x-2 z-20 h-0.5 -translate-y-1/2 rounded-full bg-brand"
						style={{ top: drag.line }}
					/>
				) : null}
			</ol>
			{open ? (
				<WishNoteDialog
					key={open.item.id}
					onClose={() => setNoted(null)}
					onTop={
						ids[0] === open.item.id ? undefined : () => move(open.item.id, 0)
					}
					wish={open}
				/>
			) : null}
		</>
	);
}
