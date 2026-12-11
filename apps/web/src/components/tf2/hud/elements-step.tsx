"use client";

// Step 2: every element of the screen on show, grouped by what it is, with
// the picked one's fields above the list. An element the HUD does not draw
// is marked, and so is one the layout changes.

import { Button } from "@hype/ui/components/button";
import { EyeOffIcon } from "lucide-react";
import type { BoardElement } from "@/lib/tf2/hud/frames";
import { findPanel } from "@/lib/tf2/hud/frames";
import { resetScreen } from "@/lib/tf2/hud/layout";
import { ELEMENT_GROUPS, SCREEN_SHORT } from "@/lib/tf2/hud/look";
import { Choice } from "../choice";
import { SfmStep } from "../sfm/sfm-step";
import { Inspector } from "./inspector";
import { stepNumber } from "./steps";
import type { BuilderState } from "./use-builder-state";

function ElementButton({
	element,
	onPick,
	picked,
}: {
	element: BoardElement;
	onPick: () => void;
	picked: boolean;
}) {
	const changed = Boolean(element.style);
	return (
		<Choice
			className="flex h-9 items-center gap-1.5 px-2.5 text-left text-sm"
			on={picked}
			onClick={onPick}
		>
			<span className="min-w-0 flex-1 truncate">{element.def.name}</span>
			{element.shown ? null : (
				<EyeOffIcon aria-label="Not drawn" className="size-3.5 shrink-0" />
			)}
			{changed ? (
				<span
					aria-label="Changed"
					className="size-1.5 shrink-0 rounded-full bg-current"
					role="img"
				/>
			) : null}
		</Choice>
	);
}

export function ElementsStep({
	elements,
	state,
}: {
	elements: readonly BoardElement[];
	state: BuilderState;
}) {
	const { edit, layout, select, selected } = state;
	const picked = findPanel(elements, selected);
	const pickedElement = elements.find(
		(entry) => entry.def.id === selected?.element
	);
	const screenChanged = Boolean(layout.screens[state.screen]);
	return (
		<SfmStep n={stepNumber("Elements")} title="Elements">
			{picked && pickedElement ? (
				<Inspector
					edit={edit}
					element={pickedElement}
					layout={layout}
					onPick={select}
					panel={picked}
				/>
			) : null}
			{ELEMENT_GROUPS.map((group) => {
				const members = elements.filter((entry) =>
					group.kinds.includes(entry.def.kind)
				);
				if (members.length === 0) {
					return null;
				}
				return (
					<div className="space-y-1.5" key={group.name}>
						<h3 className="font-medium text-muted-foreground text-xs uppercase">
							{group.name}
						</h3>
						<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
							{members.map((element) => (
								<ElementButton
									element={element}
									key={element.def.id}
									onPick={() => select(element.target)}
									picked={selected?.element === element.def.id}
								/>
							))}
						</div>
					</div>
				);
			})}
			<Button
				disabled={!screenChanged}
				onClick={() => {
					select(undefined);
					edit((current) => resetScreen(current, state.screen));
				}}
				size="sm"
				variant="outline"
			>
				Reset {SCREEN_SHORT[state.screen]}
			</Button>
		</SfmStep>
	);
}
