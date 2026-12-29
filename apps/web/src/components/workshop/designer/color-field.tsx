"use client";

import { ColorPicker } from "@hype/ui/components/color-picker";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";
import { useId } from "react";

import { TAP_TALL } from "@/lib/tap-area";
import { chatColorWarning } from "./chat-colors";

/** One quick colour: 6 hex digits, no `#`, and its name. */
export interface Swatch {
	hex: string;
	name: string;
}

/** Colours players reach for: TF2's chat palette and the item qualities. */
export const SWATCHES: readonly Swatch[] = [
	{ hex: "ffffff", name: "White" },
	{ hex: "fbeccb", name: "TF2 chat" },
	{ hex: "b8383b", name: "RED" },
	{ hex: "5885a2", name: "BLU" },
	{ hex: "4bdeff", name: "Titan blue" },
	{ hex: "64e765", name: "Green" },
	{ hex: "ffd700", name: "Gold" },
	{ hex: "ffa600", name: "Orange" },
	{ hex: "ef4293", name: "Pink" },
	{ hex: "ac00e6", name: "Purple" },
	{ hex: "eb4b4b", name: "Titanium" },
];

/** Row of colour buttons. `onPick` gets 6 hex digits. */
export function SwatchRow({
	label,
	onPick,
	selected,
	swatches = SWATCHES,
}: {
	label: string;
	onPick: (hex: string) => void;
	selected?: string | null;
	swatches?: readonly Swatch[];
}) {
	return (
		<div className="flex flex-wrap gap-1.5 pointer-coarse:gap-[8px]">
			{swatches.map((swatch) => (
				<button
					aria-label={`${label}: ${swatch.name}`}
					aria-pressed={selected === swatch.hex}
					className={cn(
						TAP_TALL,
						"size-7 pointer-coarse:size-[36px] rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-3 focus-visible:ring-ring",
						selected === swatch.hex && "ring-2 ring-foreground"
					)}
					key={swatch.hex}
					onClick={() => onPick(swatch.hex)}
					style={{ backgroundColor: `#${swatch.hex}` }}
					title={swatch.name}
					type="button"
				/>
			))}
		</div>
	);
}

/**
 * One colour: the shared colour picker, quick swatches, and a warning in
 * words when the colour is hard to read on TF2's chat background.
 */
export function ColorField({
	label,
	onChange,
	swatches,
	value,
	warn = true,
}: {
	label: string;
	onChange: (hex: string) => void;
	/** Quick picks under the picker (TF2 chat colours by default). */
	swatches?: readonly Swatch[];
	/** 6 hex digits, no `#`. */
	value: string;
	/** Check the colour against the game's chat background. */
	warn?: boolean;
}) {
	const id = useId();
	const warning = warn ? chatColorWarning(value) : null;
	return (
		<div className="grid gap-2">
			<Label htmlFor={id}>{label}</Label>
			<div className="flex flex-wrap items-center gap-3">
				<ColorPicker
					className="h-9 w-14"
					describedBy={warning ? `${id}-warning` : undefined}
					id={id}
					label={label}
					onValueChange={(hex) => onChange(hex.slice(1))}
					value={value}
				/>
				<span className="text-muted-foreground text-sm uppercase tabular-nums">
					#{value}
				</span>
			</div>
			<SwatchRow
				label={label}
				onPick={onChange}
				selected={value}
				swatches={swatches}
			/>
			{warning ? (
				<p
					className="flex items-center gap-1.5 text-sm text-warning"
					id={`${id}-warning`}
					role="status"
				>
					<TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
					{warning}
				</p>
			) : null}
		</div>
	);
}
