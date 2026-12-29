"use client";

// "Open", "Use" or "Equip" in the item popover (#2030), where its Inventory
// link is. A chunk of its own: the popover is in the first load of every page.
import type { ReactNode } from "react";

import { useItemAct } from "@/components/inventory/use-item-act";
import { TileFace } from "./tile-face";

export function ActTile({
	className,
	copy,
	detail,
	itemId,
	link,
	onPress,
}: {
	className: string;
	/** Id of the player's own copy shown, or the serial of anybody's. */
	copy?: number | string | null;
	/** How many the player owns ("x3"). */
	detail: string | undefined;
	itemId: string;
	/** The Inventory link, while there is nothing else to do. */
	link: ReactNode;
	/** Closes the popover. */
	onPress: () => void;
}) {
	// The copy they look at, as "Add to book" next to it does, not the one the
	// server picks (#4640). A serial can be another player's copy: one of theirs.
	const copyId = typeof copy === "string" ? copy : undefined;
	const { act, press } = useItemAct({ copyId, itemId });
	if (!act) {
		return link;
	}
	const { name, ...face } = act;
	return (
		<button
			className={className}
			onClick={() => {
				onPress();
				press();
			}}
			title={name}
			type="button"
		>
			<TileFace {...face} detail={detail} />
		</button>
	);
}
