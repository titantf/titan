"use client";

import { Button } from "@hype/ui/components/button";
import { StoreIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useT } from "@/i18n/provider";

import { useInvalidateWithout } from "./hooks";
import type { InspectResult } from "./types";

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
	actions,
	id,
	onDone,
	onHold = false,
}: {
	/** `marketLocked`: no button at all. A refusal shows it switched off. */
	actions: Pick<
		NonNullable<InspectResult["actions"]>,
		"marketLocked" | "refusals"
	>;
	/** The copy (inventory item id). */
	id: string;
	/** The copy left the inventory: it is listed or sold. */
	onDone: () => void;
	/** The copy is on hold (#483): the details above the buttons say why. */
	onHold?: boolean;
}) {
	const t = useT();
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const itemsGone = useInvalidateWithout();
	if (actions.marketLocked) {
		return null;
	}
	if (actions.refusals?.market) {
		return (
			<Button disabled size="sm" variant="outline">
				{onHold ? t("On hold") : t("Cannot be sold on the Marketplace")}
			</Button>
		);
	}
	return (
		<>
			<Button onClick={() => setOpen(true)} size="sm" variant="outline">
				<StoreIcon />
				{t("List on Market")}
			</Button>
			{mounted ? (
				<SellItemDialog
					initialItemId={id}
					onListed={() => {
						onDone();
						itemsGone(id).catch(() => undefined);
					}}
					onOpenChange={setOpen}
					open={open}
				/>
			) : null}
		</>
	);
}
