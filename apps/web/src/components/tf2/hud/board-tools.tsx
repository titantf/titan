"use client";

// The board's tools: undo and redo (Ctrl+Z, Ctrl+Shift+Z), the grid drags
// snap to, and the screen ratio the board previews and the HUD is built for.

import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { Redo2Icon, Undo2Icon } from "lucide-react";
import { useId } from "react";

import { setRatio } from "@/lib/tf2/hud/layout";
import { RATIOS } from "@/lib/tf2/hud/look";

import { Choice } from "../choice";
import type { BuilderState } from "./use-builder-state";

export function BoardTools({ state }: { state: BuilderState }) {
	const { history, layout } = state;
	const gridId = useId();
	return (
		<div className="bg-muted/50 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl p-1.5 text-sm">
			<div className="flex gap-1">
				<Button
					aria-label="Undo"
					disabled={!history.canUndo}
					onClick={history.undo}
					size="icon"
					title="Undo (Ctrl+Z)"
					variant="ghost"
				>
					<Undo2Icon />
				</Button>
				<Button
					aria-label="Redo"
					disabled={!history.canRedo}
					onClick={history.redo}
					size="icon"
					title="Redo (Ctrl+Shift+Z)"
					variant="ghost"
				>
					<Redo2Icon />
				</Button>
			</div>
			<label className="flex items-center gap-2" htmlFor={gridId}>
				<Switch
					checked={state.grid}
					id={gridId}
					onCheckedChange={state.setGrid}
				/>
				Snap to grid
			</label>
			<fieldset aria-label="Screen ratio" className="ml-auto flex gap-1">
				{RATIOS.map((ratio) => (
					<Choice
						className="h-8 px-2.5 font-medium tabular-nums"
						key={ratio.id}
						on={layout.ratio === ratio.id}
						onClick={() => state.edit((current) => setRatio(current, ratio.id))}
					>
						{ratio.name}
					</Choice>
				))}
			</fieldset>
		</div>
	);
}
