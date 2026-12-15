"use client";

import {
	TAG_COLOR_BYTES,
	TAG_MAX_BYTES,
	tagByteLength,
} from "@hype/contracts/workshop-tags";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useId, useState } from "react";

import { ColorField, SwatchRow } from "./color-field";
import type { DesignState } from "./designer-state";
import { applyTextEdit, colorRange, encodeTag } from "./tag-model";

type Update = (patch: Partial<DesignState>) => void;

/** How much of the game's 63 bytes the tag uses, in words and as a bar. */
function SpaceMeter({ used }: { used: number }) {
	const over = used > TAG_MAX_BYTES;
	const share = Math.min(100, Math.round((used / TAG_MAX_BYTES) * 100));
	return (
		<div className="grid gap-1">
			<div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-tint">
				<div
					className={cn(
						"h-full rounded-full",
						over ? "bg-destructive" : "bg-brand"
					)}
					style={{ width: `${share}%` }}
				/>
			</div>
			<p
				className={cn(
					"text-xs tabular-nums",
					over ? "text-destructive" : "text-muted-foreground"
				)}
			>
				{over
					? `Too long for the game by ${used - TAG_MAX_BYTES}.`
					: `${used} of ${TAG_MAX_BYTES} used.`}{" "}
				Each colour change uses {TAG_COLOR_BYTES}.
			</p>
		</div>
	);
}

/**
 * The name tag: its text, its colour, other colours for parts of it (select
 * the part, pick the colour: the codes are written for you), and whether it
 * goes after the name.
 */
export function TagEditor({
	state,
	update,
}: {
	state: DesignState;
	update: Update;
}) {
	const textId = useId();
	const afterId = useId();
	const customId = useId();
	// The last colour picked with "Another colour", so the picker opens on it.
	const [custom, setCustom] = useState("#ffffff");
	// The last selection made in the text field: it survives the click on a colour.
	const [range, setRange] = useState<[number, number] | null>(null);
	const selected = range ? state.tagText.slice(range[0], range[1]) : "";
	const used = tagByteLength(
		encodeTag(state.tagText, state.tagColors, state.color)
	);

	const paint = (color: string | null) => {
		if (range) {
			update({
				tagColors: colorRange(state.tagColors, range[0], range[1], color),
			});
		}
	};

	return (
		<div className="grid gap-5">
			<div className="grid gap-2">
				<Label htmlFor={textId}>Tag text</Label>
				<Input
					autoComplete="off"
					id={textId}
					onChange={(event) => {
						const next = event.target.value;
						update({
							tagColors: applyTextEdit(state.tagText, state.tagColors, next),
							tagText: next,
						});
						setRange(null);
					}}
					onSelect={(event) => {
						const { selectionEnd, selectionStart } = event.currentTarget;
						setRange(
							selectionStart !== null &&
								selectionEnd !== null &&
								selectionEnd > selectionStart
								? [selectionStart, selectionEnd]
								: null
						);
					}}
					placeholder="The Unkillable"
					spellCheck={false}
					value={state.tagText}
				/>
				<SpaceMeter used={used} />
			</div>

			<ColorField
				label="Tag colour"
				onChange={(color) => update({ color })}
				value={state.color}
			/>

			<fieldset className="grid gap-2 rounded-xl bg-tint p-3">
				<legend className="sr-only">Colour part of the text</legend>
				<p aria-hidden className="font-medium text-sm">
					Colour part of the text
				</p>
				<p className="text-muted-foreground text-sm" role="status">
					{selected
						? `Selected: "${selected}". Pick its colour.`
						: "Select part of the text above, then pick a colour for it here."}
				</p>
				{selected ? (
					<>
						<SwatchRow label="Colour the selection" onPick={paint} />
						<div className="flex flex-wrap items-center gap-3">
							<div className="flex items-center gap-2 text-sm">
								<ColorPicker
									className="h-8 w-12"
									id={customId}
									label="Another colour"
									onValueChange={(hex) => {
										setCustom(hex);
										paint(hex);
									}}
									value={custom}
								/>
								<label htmlFor={customId}>Another colour</label>
							</div>
							<Button
								onClick={() => paint(null)}
								size="sm"
								type="button"
								variant="ghost"
							>
								Back to the tag colour
							</Button>
						</div>
					</>
				) : null}
			</fieldset>

			<div className="flex items-start gap-2">
				<Switch
					checked={state.afterName}
					className="mt-0.5"
					id={afterId}
					onCheckedChange={(afterName) => update({ afterName })}
				/>
				<div className="space-y-0.5">
					<Label htmlFor={afterId}>Show it after the name</Label>
					<p className="text-muted-foreground text-xs">
						Off: the tag comes first, then your name.
					</p>
				</div>
			</div>
		</div>
	);
}
