"use client";

// The options under the /plus "Try it" scene: what each perk lets you pick in
// game (!tag and !tcolor, !hudcolor, /fakeitem, !ctrail and !ctc), drawn with
// TF2's paint cans as colour swatches.
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { ColourInput } from "@/components/core/player-setting-controls";
import { PAINTS, paintCss } from "@/components/tf2/paints";
import {
	ITEM_METHODS,
	ITEM_QUALITIES,
} from "@/components/tf2-scene/screen/lines";
import { TAP_AREA } from "@/lib/tap-area";

const CHIP = cn(
	TAP_AREA,
	"inline-flex h-8 items-center gap-1.5 rounded-md bg-muted px-2.5 font-medium text-muted-foreground text-xs hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background"
);
const SWATCH = cn(
	TAP_AREA,
	"size-7 shrink-0 rounded-full outline-none ring-offset-2 ring-offset-background transition-transform hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-3 aria-pressed:ring-foreground"
);

/** A hex colour without "#", as the settings keep it. */
const hexOfPaint = (color: number) =>
	color.toString(16).padStart(6, "0").toUpperCase();

function Field({ children, label }: { children: ReactNode; label: string }) {
	return (
		<fieldset className="min-w-0 space-y-2">
			<legend className="mb-2 font-medium text-sm">{label}</legend>
			{children}
		</fieldset>
	);
}

/** Paint can swatches and a hex box for one colour. */
export function ColourField({
	label,
	onChange,
	value,
}: {
	label: string;
	onChange: (hex: string) => void;
	value: string;
}) {
	const can = PAINTS.find((paint) => hexOfPaint(paint.color) === value);
	return (
		<Field label={label}>
			{/* Phones: room for a finger, so no area lies on the next can. */}
			<div className="flex flex-wrap gap-2 max-md:gap-x-[16px] max-md:gap-y-[20px]">
				{PAINTS.map((paint) => (
					<button
						aria-label={paint.name}
						aria-pressed={can === paint}
						className={SWATCH}
						key={paint.name}
						onClick={() => onChange(hexOfPaint(paint.color))}
						style={{ background: paintCss(paint.color) }}
						title={paint.name}
						type="button"
					/>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-3">
				<div className="w-40">
					<ColourInput label={label} onChange={onChange} value={value} />
				</div>
				<span className="text-muted-foreground text-xs">
					{can?.name ?? "Your own colour"}
				</span>
			</div>
		</Field>
	);
}

/** Chips for one pick out of a few. */
export function ChipField<T extends string>({
	label,
	onChange,
	options,
	value,
}: {
	label: string;
	onChange: (value: T) => void;
	options: readonly { color?: string; label: string; value: T }[];
	value: T;
}) {
	return (
		<Field label={label}>
			<div className="flex flex-wrap gap-1.5 max-md:gap-y-[16px]">
				{options.map((option) => (
					<button
						aria-pressed={option.value === value}
						className={CHIP}
						key={option.value}
						onClick={() => onChange(option.value)}
						type="button"
					>
						{option.color ? (
							<span
								aria-hidden
								className="size-2.5 rounded-full"
								style={{ background: option.color }}
							/>
						) : null}
						{option.label}
					</button>
				))}
			</div>
		</Field>
	);
}

/** A short text, like the custom tag or the fake item's name. */
export function TextField({
	id,
	label,
	maxLength,
	onChange,
	value,
}: {
	id: string;
	label: string;
	maxLength: number;
	onChange: (value: string) => void;
	value: string;
}) {
	return (
		<div className={cn("min-w-0 space-y-1.5")}>
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				maxLength={maxLength}
				onChange={(event) => onChange(event.target.value)}
				value={value}
			/>
		</div>
	);
}

export const QUALITY_OPTIONS = ITEM_QUALITIES.map((quality) => ({
	color: quality.color,
	label: quality.label,
	value: quality.label,
}));

const METHOD_LEAD = /^has (been )?/;
const FIRST_LETTER = /^./;

export const METHOD_OPTIONS = ITEM_METHODS.map((method) => ({
	// "has found:" -> "Found"
	label: method
		.replace(METHOD_LEAD, "")
		.replace(":", "")
		.replace(FIRST_LETTER, (first) => first.toUpperCase()),
	value: method,
}));
