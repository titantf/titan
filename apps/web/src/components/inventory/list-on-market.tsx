"use client";

import { Button } from "@hype/ui/components/button";
import { StoreIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { useInvalidateInventory } from "./hooks";

/* The sell form is a chunk of its own, loaded on first open. */
const SellItemDialog = dynamic(
	() =>
		import("@/components/market/sell-item-dialog").then(
			(m) => m.SellItemDialog
		),
	{ ssr: false }
);

/** "List on Market" (#1525): the sell form opens here with this copy picked. */
export function ListOnMarket({
	id,
	onDone,
}: {
	/** The copy (inventory item id). */
	id: string;
	/** The copy left the inventory: it is listed or sold. */
	onDone: () => void;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const invalidate = useInvalidateInventory();
	return (
		<>
			<Button onClick={() => setOpen(true)} size="sm" variant="outline">
				<StoreIcon />
				List on Market
			</Button>
			{mounted ? (
				<SellItemDialog
					initialItemId={id}
					onListed={() => {
						onDone();
						invalidate().catch(() => undefined);
					}}
					onOpenChange={setOpen}
					open={open}
				/>
			) : null}
		</>
	);
}
