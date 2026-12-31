"use client";

// Selecting squads (#1618): the tick and the ring around a card, and the bar
// with what can be done to all of them.

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { CopyIcon, CopyPlusIcon, ScissorsIcon, Trash2Icon } from "lucide-react";
import {
	createContext,
	type MouseEvent,
	type ReactNode,
	useContext,
} from "react";

import type { Wave } from "@/lib/mvm/mission";

import { Tool } from "./edit-tool";
import { useSendKeys } from "./squad-carry";
import { TOUCH_ROW } from "./touch";
import { NEW_WAVE } from "./use-squad-carry";
import type { SquadSelection } from "./use-squad-selection";

const Selected = createContext<SquadSelection | null>(null);
export const SquadSelectionProvider = Selected.Provider;
export const useSelected = () => useContext(Selected);

/** Whether a press is on the card's own line, which opens it. */
const onLine = ({ currentTarget, target }: MouseEvent<HTMLElement>) =>
	target instanceof Node &&
	currentTarget.querySelector("button[aria-expanded]")?.contains(target) ===
		true;

/** A squad's card, with its tick while squads are being selected. */
export function PickFrame({
	children,
	id,
	label,
}: {
	children: ReactNode;
	id: string;
	/** "squad 2". */
	label: string;
}) {
	const selection = useContext(Selected);
	const sendKeys = useSendKeys(id);
	if (!selection) {
		return children;
	}
	const picked = selection.has(id);
	const press = {
		onClickCapture: (event: MouseEvent<HTMLElement>) => {
			const more = event.ctrlKey || event.metaKey;
			if (!((event.shiftKey || more || selection.mode) && onLine(event))) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			if (event.shiftKey) {
				selection.range(id, more);
			} else {
				selection.toggle(id);
			}
		},
		// Shift with a press marks the text in between.
		onMouseDownCapture: (event: MouseEvent<HTMLElement>) => {
			if (event.shiftKey && onLine(event)) {
				event.preventDefault();
			}
		},
	};
	return (
		<div
			className={cn(
				"flex min-w-0 items-start rounded-xl",
				picked && "ring-2 ring-brand-text"
			)}
			{...press}
			{...sendKeys}
		>
			{selection.active ? (
				<span className="flex min-h-15 pointer-coarse:w-11 w-9 shrink-0 items-center justify-center max-sm:w-11">
					<Checkbox
						aria-label={`Select ${label}`}
						checked={picked}
						className="pointer-coarse:after:-inset-3.5 max-sm:after:-inset-3.5"
						onCheckedChange={() => selection.toggle(id)}
					/>
				</span>
			) : null}
			<div className="min-w-0 flex-1">{children}</div>
		</div>
	);
}

export interface GroupActions {
	copy: () => void;
	cut: () => void;
	duplicate: () => void;
	/** To a wave by id, or to `NEW_WAVE`. */
	move: (waveId: string) => void;
	remove: () => void;
}

/** What can be done to the selected squads. */
export function SelectBar({
	actions,
	selection,
	waveId,
	waves,
}: {
	actions: GroupActions;
	selection: SquadSelection;
	waveId: string | undefined;
	waves: readonly Wave[];
}) {
	const { length } = selection.ids;
	const none = length === 0;
	const places = [
		...waves.flatMap(({ id }, i) =>
			id === waveId ? [] : [{ label: `Wave ${i + 1}`, value: id }]
		),
		{ label: "A new wave", value: NEW_WAVE },
	];
	return (
		<>
			<span className="px-1 text-sm tabular-nums" role="status">
				{none ? "Pick squads" : `${length} selected`}
			</span>
			<Button className={TOUCH_ROW} onClick={selection.all} variant="ghost">
				All
			</Button>
			<OptionSelect
				aria-label="Move to"
				className="pointer-coarse:h-11! w-32 max-sm:h-11!"
				disabled={none}
				onValueChange={actions.move}
				options={places}
				placeholder="Move to…"
				value=""
			/>
			<Tool
				disabled={none}
				icon={CopyPlusIcon}
				label="Duplicate selected squads"
				onClick={actions.duplicate}
				tip="Duplicate (Ctrl+D)"
			/>
			<Tool
				disabled={none}
				icon={CopyIcon}
				label="Copy selected squads"
				onClick={actions.copy}
				tip="Copy (Ctrl+C)"
			/>
			<Tool
				disabled={none}
				icon={ScissorsIcon}
				label="Cut selected squads"
				onClick={actions.cut}
				tip="Cut (Ctrl+X)"
			/>
			<Tool
				disabled={none}
				icon={Trash2Icon}
				label="Delete selected squads"
				onClick={actions.remove}
				tip="Delete (Del)"
			/>
		</>
	);
}
