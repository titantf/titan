"use client";

import {
	BottomSheet,
	SheetBody,
	SheetFooter,
} from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";

import { formatNumber } from "@/lib/format";

import { type ListChoices, ListControls } from "./list-controls";

/** The sort and filters of `ListBar` on a phone. Every change counts at once. */
export function ListDrawer({
	canClear,
	noun,
	onClear,
	onOpenChange,
	open,
	shown,
	title,
	...choices
}: ListChoices & {
	canClear: boolean;
	noun: string;
	onClear: () => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	shown: number | undefined;
	title: string;
}) {
	return (
		<BottomSheet onOpenChange={onOpenChange} open={open} title={title}>
			<SheetBody className="flex flex-col gap-3 px-4 pt-1 pb-4">
				<ListControls {...choices} inDrawer />
			</SheetBody>
			<SheetFooter className="flex gap-2 px-4 pb-4">
				<Button
					className="flex-1"
					disabled={!canClear}
					onClick={(event) => {
						keepFocusNear(event);
						onClear();
					}}
					type="button"
					variant="secondary"
				>
					Clear filters
				</Button>
				<Button
					className="flex-1"
					onClick={() => onOpenChange(false)}
					type="button"
				>
					{`Show ${shown === undefined ? noun : formatNumber(shown)}`}
				</Button>
			</SheetFooter>
		</BottomSheet>
	);
}
