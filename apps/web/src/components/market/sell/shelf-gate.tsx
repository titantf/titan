"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { ShelfFull, ShelfLine } from "../auctions/shelf-parts";
import type { useShelves } from "../use-shelves";

type Shelves = ReturnType<typeof useShelves>;

/**
 * Every listing uses a shelf of the seller's market stall. While one is
 * free this shows the sell form (`children`); when every shelf is in use it
 * shows the ways out instead: use a Shelf Expander, get one, or remove a
 * listing on My market.
 */
export function ShelfGate({
	children,
	onClose,
	shelves,
}: {
	children: ReactNode;
	onClose: () => void;
	shelves: Shelves;
}) {
	const router = useRouter();
	const { expander, usage } = shelves;
	if (!(usage && expander) || usage.used < usage.total) {
		return children;
	}
	return (
		<ShelfFull
			{...expander}
			onManage={() => {
				onClose();
				router.push("/market?tab=mine#my-listings" as Route);
			}}
			usage={usage}
		/>
	);
}

/** "Uses 1 of your 5 shelves", above the list button once shelves loaded. */
export function SellShelfLine({ shelves }: { shelves: Shelves }) {
	return shelves.usage ? <ShelfLine usage={shelves.usage} /> : null;
}
