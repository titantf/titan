"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import type { ReactNode } from "react";
import { useState } from "react";
import {
	pickedItems,
	StakeItemPicker,
	useStakeItems,
} from "@/components/casino/stake-item-picker";

interface PickerState {
	ids: string[];
	total: number;
}

/**
 * A dialog around the inventory item picker for a coinflip or the jackpot.
 * The picker mounts while the dialog is open; `actions` get the picked ids
 * and their value.
 */
export function StakeItemDialog({
	open,
	onOpenChange,
	purpose,
	title,
	description,
	maxItems,
	actions,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	purpose: "coinflip" | "jackpot";
	title: string;
	description?: ReactNode;
	maxItems: number;
	actions: (state: PickerState, reset: () => void) => ReactNode;
}) {
	const [selected, setSelected] = useState<string[]>([]);
	const query = useStakeItems(purpose, open);
	const { total } = pickedItems(query.data?.items ?? [], selected);
	const reset = () => setSelected([]);

	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					reset();
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					{description ? (
						<DialogDescription>{description}</DialogDescription>
					) : null}
				</DialogHeader>
				{open ? (
					<StakeItemPicker
						from={purpose}
						maxItems={maxItems}
						onChange={setSelected}
						selected={selected}
					/>
				) : null}
				<DialogFooter>{actions({ ids: selected, total }, reset)}</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
