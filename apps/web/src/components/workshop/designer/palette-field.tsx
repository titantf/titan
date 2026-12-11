"use client";

import { ITEM_TEXT_PALETTE } from "@hype/contracts/item-text-rules";
import { useId } from "react";

/** `#RRGGBB` of the palette as the designer keeps it: 6 lower-case digits. */
const digits = (hex: string) => hex.slice(1).toLowerCase();

/**
 * One colour of the game's palette for a text item (`ITEM_TEXT_PALETTE`):
 * the 16 colours the game accepts, drawn on TF2's dark chat box so each one
 * reads the way it will in game. Native radio buttons (arrow keys move the
 * choice); the chosen colour is also named in words.
 */
export function PaletteField({
	label,
	onChange,
	value,
}: {
	label: string;
	/** 6 lower-case hex digits, no `#`. */
	onChange: (hex: string) => void;
	/** 6 hex digits, no `#`. */
	value: string;
}) {
	const name = useId();
	const selected = ITEM_TEXT_PALETTE.find(
		(c) => digits(c.hex) === value.toLowerCase()
	);
	return (
		<fieldset className="grid gap-2">
			<legend className="mb-2 flex w-full items-baseline justify-between gap-3">
				<span className="text-sm font-medium">{label}</span>
				<span className="text-muted-foreground text-sm">
					{selected ? selected.name : "Pick one of the game's 16"}
				</span>
			</legend>
			<div className="grid grid-cols-8 gap-2 rounded-xl bg-[#1a1612] p-3 sm:gap-2.5">
				{ITEM_TEXT_PALETTE.map((color) => (
					<label
						className="group relative flex cursor-pointer justify-center"
						key={color.hex}
						title={color.name}
					>
						<input
							checked={selected?.hex === color.hex}
							className="peer sr-only"
							name={name}
							onChange={() => onChange(digits(color.hex))}
							type="radio"
							value={digits(color.hex)}
						/>
						<span className="sr-only">{color.name}</span>
						<span
							aria-hidden
							className="peer-focus-visible:ring-ring aspect-square w-full max-w-9 rounded-full ring-offset-2 ring-offset-[#1a1612] transition-transform group-hover:scale-105 peer-checked:scale-110 peer-checked:ring-2 peer-checked:ring-white peer-focus-visible:ring-3 motion-reduce:transition-none"
							style={{ backgroundColor: color.hex }}
						/>
					</label>
				))}
			</div>
		</fieldset>
	);
}
