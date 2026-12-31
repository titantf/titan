"use client";

// The board side of the builder: the screen picks, the board itself with
// pointer and key gestures, the board's tools (undo, redo, grid, preview
// ratio), what the picked panel is and where it sits, and on the game
// screen the moment of the match the board shows.

import { findScreen, HUD_SCREENS } from "@hype/tf-hud";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useContext, useRef } from "react";

import { type BoardElement, findPanel } from "@/lib/tf2/hud/frames";
import { screenExtent } from "@/lib/tf2/hud/geometry";
import { setPlacement } from "@/lib/tf2/hud/layout";
import { ratioValue, SCREEN_SHORT } from "@/lib/tf2/hud/look";
import { movePlacement } from "@/lib/tf2/hud/placing";

import { Choice } from "../choice";
import { HudBoard } from "./board";
import { BoardTools } from "./board-tools";
import { MomentPicks } from "./moment-picks";
import { PickedLine } from "./picked-line";
import { StepsAsTabs } from "./step-panel";
import { useBoardGesture } from "./use-board-gesture";
import { useBuilderKeys } from "./use-builder-keys";
import type { BuilderState } from "./use-builder-state";

export function BoardPane({
	elements,
	state,
	tools,
	underlay,
}: {
	elements: readonly BoardElement[];
	state: BuilderState;
	/** The page's own tools, next to undo and redo. */
	tools?: ReactNode;
	/** The game HUD drawn still under the screen (win panel, MvM). */
	underlay?: readonly BoardElement[];
}) {
	const { history, layout, preview, select, selected } = state;
	const tabbed = useContext(StepsAsTabs);
	const board = useRef<HTMLDivElement>(null);
	const screen = findScreen(state.screen);
	const ratio = ratioValue(layout.ratio);
	const extent = screenExtent(ratio);
	const picked = findPanel(elements, selected);

	const handlers = useBoardGesture({
		board,
		elements,
		extent,
		grid: state.grid,
		layout,
		onCommit: history.commit,
		onPick: select,
		onPreview: history.preview,
		selected,
	});

	useBuilderKeys({
		letGo: () => {
			if (!selected) {
				return false;
			}
			select(undefined);
			return true;
		},
		nudge: (dx, dy) => {
			if (!(picked && selected)) {
				return false;
			}
			const change = movePlacement(picked, dx, dy, 1);
			state.edit((current) => setPlacement(current, selected, change));
			return true;
		},
		redo: history.redo,
		undo: history.undo,
	});

	return (
		<div
			className={cn(
				"min-w-0 space-y-3 self-start",
				tabbed ? "sticky top-(--hud-top,0px)" : "lg:sticky lg:top-6"
			)}
		>
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset will not shrink below its content, the screen row has to scroll */}
			<div
				aria-label="Screens"
				className="-mx-1 -mt-1 flex gap-1.5 overflow-x-auto p-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible"
				role="group"
			>
				{HUD_SCREENS.map((entry) => (
					<Choice
						className="h-9 shrink-0 px-3 font-medium text-sm"
						key={entry.id}
						on={entry.id === screen.id}
						onClick={() => state.pickScreen(entry.id)}
						title={entry.name}
					>
						{SCREEN_SHORT[entry.id]}
					</Choice>
				))}
			</div>
			<HudBoard
				boardRef={board}
				className="rounded-2xl"
				ctx={{ layout, screen: screen.id, state: preview }}
				elements={elements}
				grid={state.grid}
				handlers={handlers}
				label={`${screen.name}, as your HUD draws it`}
				ratio={ratio}
				screen={screen}
				selected={selected}
				underlay={underlay}
			/>
			<PickedLine onLetGo={() => select(undefined)} panel={picked} />
			<BoardTools extra={tools} state={state} />
			{screen.id === "game" ? (
				<MomentPicks onChange={state.setPreview} value={preview} />
			) : null}
		</div>
	);
}
