"use client";

import {
	DAILY_TITLE_GRADIENTS,
	TITAN_PLUS_GRADIENT,
} from "@hype/contracts/title-gradient";
import { titleDef } from "@hype/contracts/titles-catalog";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { TAP_TALL } from "@/lib/tap-area";
import type { DesignState } from "./designer-state";
import { applyTagGradient, tagGradientStops } from "./tag-model";

type Update = (patch: Partial<DesignState>) => void;

const MAX_PICKS = 4;

/** Ready-made colour sets: the Titan+ title and the titles of the day. */
const PRESETS: readonly { name: string; picks: readonly string[] }[] = [
	{ name: "Titan+", picks: TITAN_PLUS_GRADIENT.stops.slice(0, 4) },
	...Object.entries(DAILY_TITLE_GRADIENTS).map(([id, gradient]) => ({
		name: titleDef(id)?.name ?? id,
		picks: gradient.stops,
	})),
];

const bar = (picks: readonly string[]) =>
	`linear-gradient(90deg, ${tagGradientStops(picks, 12)
		.map((hex) => `#${hex}`)
		.join(", ")})`;

/**
 * A gradient across the tag (#1343, mythic name tags): pick two to four
 * colours (or a title's set), and every letter gets its colour, worked out
 * to fit the game's byte limit. With part of the text selected, only that
 * part is coloured.
 */
export function TagGradient({
	range,
	state,
	update,
}: {
	range: [number, number] | null;
	state: DesignState;
	update: Update;
}) {
	const [picks, setPicks] = useState<string[]>(["#5773f1", "#ef4293"]);
	const [note, setNote] = useState("");

	const apply = () => {
		const laid = applyTagGradient({
			base: state.color,
			colors: state.tagColors,
			end: range?.[1] ?? 0,
			picks,
			start: range?.[0] ?? 0,
			text: state.tagText,
		});
		if (!laid) {
			setNote("Type the tag's text first.");
			return;
		}
		update({ color: laid.base, tagColors: laid.colors });
		setNote(
			laid.steps >= laid.letters
				? `Every letter has its own colour (${laid.steps} steps).`
				: `${laid.steps} colour steps fit in the game's limit, so some letters share one.`
		);
	};

	return (
		<fieldset className="grid gap-3 rounded-xl bg-tint p-3">
			<legend className="sr-only">Gradient</legend>
			<p aria-hidden className="font-medium text-sm">
				Gradient
			</p>
			<p className="text-muted-foreground text-sm">
				Pick a few colours and every letter gets its own shade, worked out for
				you.
				{range ? " Only the selected part is coloured." : ""}
			</p>
			<div
				aria-hidden
				className="h-3 rounded-full"
				style={{ backgroundImage: bar(picks) }}
			/>
			<div className="flex flex-wrap items-center gap-2">
				{picks.map((pick, index) => (
					<ColorPicker
						className="h-8 w-12"
						// biome-ignore lint/suspicious/noArrayIndexKey: picks are positional
						key={index}
						label={`Gradient colour ${index + 1}`}
						onValueChange={(hex) =>
							setPicks(picks.map((p, i) => (i === index ? hex : p)))
						}
						value={pick}
					/>
				))}
				{picks.length < MAX_PICKS ? (
					<Button
						onClick={() => setPicks([...picks, picks.at(-1) ?? "#ffffff"])}
						size="sm"
						type="button"
						variant="ghost"
					>
						Add a colour
					</Button>
				) : null}
				{picks.length > 2 ? (
					<Button
						onClick={() => setPicks(picks.slice(0, -1))}
						size="sm"
						type="button"
						variant="ghost"
					>
						Remove the last
					</Button>
				) : null}
			</div>
			<div className="flex flex-wrap gap-1.5 pointer-coarse:gap-[8px]">
				{PRESETS.map((preset) => (
					<button
						aria-label={`Use the ${preset.name} colours`}
						className={cn(
							TAP_TALL,
							"h-6 pointer-coarse:h-[36px] w-14 rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-3 focus-visible:ring-ring"
						)}
						key={preset.name}
						onClick={() =>
							setPicks(preset.picks.slice(0, MAX_PICKS).map((h) => `#${h}`))
						}
						style={{ backgroundImage: bar(preset.picks) }}
						title={preset.name}
						type="button"
					/>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-3">
				<Button onClick={apply} size="sm" type="button">
					{range ? "Colour the selection" : "Colour the whole tag"}
				</Button>
				<p className="text-muted-foreground text-xs" role="status">
					{note}
				</p>
			</div>
		</fieldset>
	);
}
