"use client";

// The shop's item window (its price, Buy now, then Equip) opened over the
// place the player is in (#1525), such as a picker with a locked look. Its
// code loads when it is first opened.
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

const ItemDialog = dynamic(
	() => import("./item-dialog").then((m) => m.ItemDialog),
	{ ssr: false }
);

/**
 * `open` takes the shop item's id. Render `layer` once, inside the dialog it
 * opens from and outside any part that goes away once the item is owned: it
 * also shows the item that was just bought.
 */
export function useItemDialog(): {
	layer: ReactNode;
	open: (itemId: string) => void;
} {
	const [itemId, setItemId] = useState<string | null>(null);
	const mounted = useOpenedOnce(itemId !== null);
	return {
		layer: mounted ? (
			<ItemDialog
				itemId={itemId}
				onOpenChange={(open) => {
					if (!open) {
						setItemId(null);
					}
				}}
				onSelect={setItemId}
			/>
		) : null,
		open: setItemId,
	};
}
