"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { TakeOutResult } from "@hype/contracts/inventory";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { BookUpIcon } from "lucide-react";
import { useState } from "react";
import { ItemTile } from "@/components/items/item-tile";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useActionError, useInvalidateInventory } from "./hooks";
import { ItemFullName } from "./item-full-name";
import type { CollectionItem } from "./types";

/**
 * A press on a slotted item of the player's own book (#1821): its copy comes
 * back. An entry from before copies were kept says why it can't.
 */
export function TakeOutDialog({
	item,
	onClose,
}: {
	item: CollectionItem | null;
	onClose: () => void;
}) {
	const t = useT();
	const invalidate = useInvalidateInventory();
	// The last one stays while the dialog closes.
	const [last, setLast] = useState(item);
	if (item && item !== last) {
		setLast(item);
	}
	const takeOut = useMutation({
		mutationFn: (id: string) =>
			api.post<TakeOutResult>(`/api/inventory/collection/${id}/take-out`),
		onError: useActionError(),
		onSuccess: (res) => {
			toast.success(
				t("{item} is back in your backpack.", {
					item: `${res.item.quality} ${plainText(res.item.name)}`,
				})
			);
			onClose();
			invalidate();
		},
	});
	const slotId = last?.slotId;
	const tile = last ? { ...last, ...last.copy } : null;
	return (
		<Dialog
			onOpenChange={(open) => (open || takeOut.isPending ? null : onClose())}
			open={Boolean(item)}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>
						{slotId ? t("Take it out of your book?") : t("No copy to take out")}
					</DialogTitle>
					<DialogDescription>
						{slotId
							? t(
									"The same copy goes back to your backpack and its place in the book is empty again. You keep the XP. Slotting this item again pays no XP."
								)
							: t(
									"This item was slotted when slotting still used the copy up, so there is no copy to give back. Its place in your book stays filled."
								)}
					</DialogDescription>
				</DialogHeader>
				{tile ? (
					<div className="flex items-center gap-3">
						<ItemTile item={tile} />
						<p className="min-w-0 font-medium text-sm">
							<ItemFullName item={tile} />
						</p>
					</div>
				) : null}
				<DialogFooter>
					<Button
						disabled={takeOut.isPending}
						onClick={onClose}
						variant="ghost"
					>
						{slotId ? t("Cancel") : t("Close")}
					</Button>
					{slotId ? (
						<Button
							busy={takeOut.isPending}
							onClick={() => takeOut.mutate(slotId)}
						>
							<BookUpIcon />
							{t("Take out")}
						</Button>
					) : null}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
