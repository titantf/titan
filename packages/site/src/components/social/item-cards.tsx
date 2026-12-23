"use client";

import {
	type ReactNode,
	type RefObject,
	Suspense,
	useEffect,
	useState,
} from "react";
import { createPortal } from "react-dom";

import { type ItemCardProps, itemSlots } from "@/lib/item-slots";

interface ItemSlot {
	item: ItemCardProps;
	key: number;
	slot: HTMLElement;
}

/** An item link's place in the text, and what its card shows. */
function readSlot(link: HTMLElement, key: number): ItemSlot {
	const slot = document.createElement("span");
	link.replaceWith(slot);
	return {
		item: {
			fn: link.dataset.fn ?? "",
			href: link.getAttribute("href") ?? "",
			id: link.dataset.item ?? "",
			image: link.dataset.image ?? "",
			name: link.textContent ?? "",
			quality: link.dataset.quality ?? "",
			type: link.dataset.type ?? "",
		},
		key,
		slot,
	};
}

/**
 * The items in server HTML (`a.item-card`, #1429) as the site's item cards:
 * picture, name and quality, with the item's preview on hover. Until the
 * card's code is in, and where the site's card is not there (Titan Desktop),
 * the server's link stands in the same card. Render what this returns next
 * to the HTML.
 */
export function useItemCards(
	ref: RefObject<HTMLElement | null>,
	html: string
): ReactNode {
	const [slots, setSlots] = useState<ItemSlot[]>([]);
	useEffect(() => {
		const root = ref.current;
		const found: ItemSlot[] = [];
		const undo: (() => void)[] = [];
		if (root && itemSlots() && html.includes("item-card")) {
			for (const link of root.querySelectorAll<HTMLElement>("a.item-card")) {
				const place = readSlot(link, found.length);
				undo.push(() => place.slot.replaceWith(link));
				found.push(place);
			}
		}
		setSlots(found);
		// The links go back, so the next run finds them again.
		return () => {
			for (const restore of undo) {
				restore();
			}
		};
	}, [ref, html]);
	const Card = itemSlots()?.Card;
	if (!Card) {
		return null;
	}
	return slots.map(({ item, key, slot }) =>
		createPortal(
			<Suspense
				fallback={
					<a className="item-card" href={item.href}>
						{item.name}
					</a>
				}
			>
				<Card {...item} />
			</Suspense>,
			slot,
			String(key)
		)
	);
}
