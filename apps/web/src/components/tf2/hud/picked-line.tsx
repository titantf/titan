"use client";

// Under the board: the picked panel's name and where it sits, in the four
// keys TF2's .res files hold, and a button to let go of it.

import { findElement } from "@hype/tf-hud";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";

import type { BoardPanel } from "@/lib/tf2/hud/frames";
import { placementText } from "@/lib/tf2/hud/geometry";

/** The panel's name, under its element's for a part. */
export function panelName(panel: BoardPanel): string {
	const { element, part, screen } = panel.target;
	if (!part) {
		return panel.def.name;
	}
	const parent = findElement(screen, element)?.name;
	return parent ? `${parent}: ${panel.def.name}` : panel.def.name;
}

export function PickedLine({
	onLetGo,
	panel,
}: {
	onLetGo: () => void;
	panel: BoardPanel | undefined;
}) {
	if (!panel) {
		return null;
	}
	const place = placementText(panel.defaults, panel.style?.placement);
	return (
		<div className="bg-muted/50 flex items-center gap-3 rounded-xl py-1.5 pr-1.5 pl-3 text-sm">
			<span className="min-w-0 flex-1 truncate font-medium">
				{panelName(panel)}
			</span>
			<span className="text-muted-foreground hidden shrink-0 gap-3 tabular-nums sm:flex">
				<span>x {place.xpos}</span>
				<span>y {place.ypos}</span>
				<span>
					{place.wide} by {place.tall}
				</span>
			</span>
			<Button
				aria-label="Let go"
				onClick={onLetGo}
				size="icon-sm"
				title="Let go (Esc)"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</div>
	);
}
