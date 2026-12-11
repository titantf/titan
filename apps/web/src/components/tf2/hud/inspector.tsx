"use client";

// The picked panel's fields: whether the HUD draws it, its place and size,
// its colour and font, an element's parts (each can be picked and changed
// on its own) and its own settings. Reset puts it back to TF2's.

import type { HudLayout } from "@hype/tf-hud";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { ArrowLeftIcon } from "lucide-react";
import type { BoardElement, BoardPanel } from "@/lib/tf2/hud/frames";
import { flippedVisible } from "@/lib/tf2/hud/frames";
import type { Target } from "@/lib/tf2/hud/layout";
import {
	resetElement,
	resetPart,
	setColour,
	setFontStyle,
	setVisible,
} from "@/lib/tf2/hud/layout";
import { START_STATE } from "@/lib/tf2/hud/moment";
import { panelColour } from "@/lib/tf2/hud/paint";

import { ElementSettings } from "./element-settings";
import { ColourField, Field } from "./fields";
import { FontStyleField } from "./font-field";
import { panelName } from "./picked-line";
import { PlacementFields } from "./placement-fields";
import type { Edit } from "./use-builder-state";

function hasStyle(panel: BoardPanel): boolean {
	return Boolean(panel.style && Object.keys(panel.style).length > 0);
}

function PanelFields({
	edit,
	layout,
	panel,
}: {
	edit: (change: Edit) => void;
	layout: HudLayout;
	panel: BoardPanel;
}) {
	const { target } = panel;
	return (
		<div className="space-y-2">
			<Field label="Shown">
				<Switch
					aria-label="Shown"
					checked={panel.shown}
					onCheckedChange={() =>
						edit((current) =>
							setVisible(current, target, flippedVisible(panel, current))
						)
					}
				/>
			</Field>
			<PlacementFields edit={edit} panel={panel} />
			{panel.def.paint === "none" ? null : (
				<ColourField
					fallback={panelColour(panel, layout, START_STATE)}
					label="Colour"
					onChange={(hex) => edit((current) => setColour(current, target, hex))}
					value={panel.style?.colour}
				/>
			)}
			{panel.def.paint === "text" ? (
				<FontStyleField
					apply={(current, font) => setFontStyle(current, target, font)}
					edit={edit}
					face={panel.defaults?.face}
					layout={layout}
					style={panel.style?.font}
				/>
			) : null}
		</div>
	);
}

/** An element's parts: each is picked on its own to change it. */
function PartList({
	element,
	onPick,
}: {
	element: BoardElement;
	onPick: (target: Target) => void;
}) {
	if (element.parts.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1.5">
			<h4 className="font-medium text-muted-foreground text-xs uppercase">
				Parts
			</h4>
			<div className="flex flex-wrap gap-1.5">
				{element.parts.map((part) => (
					<Button
						className={hasStyle(part) ? "border-primary" : undefined}
						key={part.def.id}
						onClick={() => onPick(part.target)}
						size="sm"
						variant="outline"
					>
						{part.def.name}
					</Button>
				))}
			</div>
		</div>
	);
}

export function Inspector({
	edit,
	element,
	layout,
	onPick,
	panel,
}: {
	edit: (change: Edit) => void;
	/** The picked panel's element: the panel itself, or a part's. */
	element: BoardElement;
	layout: HudLayout;
	onPick: (target: Target | undefined) => void;
	panel: BoardPanel;
}) {
	const isPart = Boolean(panel.target.part);
	const changed = isPart
		? hasStyle(panel)
		: Boolean(element.style && Object.keys(element.style).length > 0);
	const reset = () =>
		edit((current) =>
			isPart
				? resetPart(current, panel.target)
				: resetElement(current, panel.target.screen, panel.target.element)
		);
	return (
		<div className="space-y-3 rounded-xl bg-card p-3">
			<div className="flex items-center gap-2">
				{isPart ? (
					<Button
						aria-label={`Back to ${element.def.name}`}
						onClick={() => onPick(element.target)}
						size="icon-sm"
						title={`Back to ${element.def.name}`}
						variant="ghost"
					>
						<ArrowLeftIcon />
					</Button>
				) : null}
				<h3 className="min-w-0 flex-1 truncate font-display font-extrabold uppercase">
					{panelName(panel)}
				</h3>
				<Button disabled={!changed} onClick={reset} size="sm" variant="outline">
					Reset
				</Button>
			</div>
			<PanelFields edit={edit} layout={layout} panel={panel} />
			{isPart ? null : (
				<>
					<PartList element={element} onPick={onPick} />
					<ElementSettings edit={edit} element={element} layout={layout} />
				</>
			)}
		</div>
	);
}
