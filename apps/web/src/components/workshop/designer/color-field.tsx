"use client";

import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";
import { useId } from "react";

import { chatColorWarning } from "./chat-colors";

/** Colours players reach for: TF2's chat palette and the item qualities. */
export const SWATCHES: { hex: string; name: string }[] = [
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
}: {
	label: string;
	onPick: (hex: string) => void;
	selected?: string | null;
}) {
	return (
		<div className="flex flex-wrap gap-1.5">
			{SWATCHES.map((swatch) => (
				<button
					aria-label={`${label}: ${swatch.name}`}
					aria-pressed={selected === swatch.hex}
					className={cn(
						"ring-offset-background focus-visible:ring-ring size-7 rounded-full ring-offset-2 outline-none focus-visible:ring-3",
						selected === swatch.hex && "ring-foreground ring-2"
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
 * One colour: the browser's colour picker, quick swatches, and a warning in
 * words when the colour is hard to read on TF2's chat background.
 */
export function ColorField({
	label,
	onChange,
	value,
	warn = true,
}: {
	label: string;
	onChange: (hex: string) => void;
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
				<input
					aria-describedby={warning ? `${id}-warning` : undefined}
					className="bg-tint focus-visible:ring-ring h-9 w-14 cursor-pointer rounded-lg p-1 outline-none focus-visible:ring-3"
					id={id}
					onChange={(event) => onChange(event.target.value.replace("#", ""))}
					type="color"
					value={`#${value}`}
				/>
				<span className="text-muted-foreground text-sm uppercase tabular-nums">
					#{value}
				</span>
			</div>
			<SwatchRow label={label} onPick={onChange} selected={value} />
			{warning ? (
				<p
					className="text-warning flex items-center gap-1.5 text-sm"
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
