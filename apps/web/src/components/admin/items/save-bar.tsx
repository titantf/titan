"use client";

import type { StaffItemFieldChange } from "@hype/contracts/staff-item-registry";
import { STAFF_ITEM_FIELD_BY_KEY } from "@hype/contracts/staff-item-registry";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { RotateCcwIcon, SaveIcon } from "lucide-react";

import { countLabel } from "@/lib/format";

/** What the bar says about the form, in one line. */
export function saveBarText({
	changes,
	creating,
	problem,
}: {
	changes: StaffItemFieldChange[];
	creating: boolean;
	problem: string | null;
}): string {
	if (problem) {
		return problem;
	}
	if (changes.length === 0) {
		return creating ? "Fill in the item, then create it." : "No changes yet.";
	}
	const labels = changes.map(
		(change) => STAFF_ITEM_FIELD_BY_KEY[change.field].label
	);
	return creating
		? `${countLabel(changes.length, "field")} set: ${labels.join(", ")}.`
		: `${countLabel(changes.length, "unsaved change")}: ${labels.join(", ")}.`;
}

/**
 * The editor's footer, stuck to the bottom of the window (above the phone
 * tab bar below `md`): what changed, Discard and Save. `problem`: why
 * saving is not possible now.
 */
export function SaveBar({
	changes,
	creating,
	problem,
	busy,
	onDiscard,
	onSave,
}: {
	changes: StaffItemFieldChange[];
	creating: boolean;
	problem: string | null;
	busy: boolean;
	onDiscard: () => void;
	onSave: () => void;
}) {
	const dirty = changes.length > 0;
	return (
		<div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 pb-3 md:bottom-0">
			<div className="bg-popover/95 ring-foreground/10 flex flex-col gap-3 rounded-xl p-3 shadow-lg ring-1 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
				<p
					aria-live="polite"
					className={
						problem
							? "text-warning min-w-0 text-sm"
							: "text-muted-foreground min-w-0 text-sm"
					}
					role="status"
				>
					{saveBarText({ changes, creating, problem })}
				</p>
				<div className="flex shrink-0 gap-2">
					<Button
						disabled={!dirty || busy}
						onClick={onDiscard}
						type="button"
						variant="outline"
					>
						<RotateCcwIcon />
						{creating ? "Start over" : "Discard"}
					</Button>
					<Button
						className="flex-1 sm:flex-none"
						disabled={!dirty || busy || problem !== null}
						onClick={onSave}
						type="button"
					>
						{busy ? <Spinner /> : <SaveIcon />}
						{creating ? "Create item" : "Save changes"}
					</Button>
				</div>
			</div>
		</div>
	);
}
