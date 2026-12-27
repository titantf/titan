"use client";

// A number of the mission (#1303): a step down, the number itself and a step
// up, with a slider under it where the usual values have a range. Any number
// can be typed, and an empty box leaves the key out of the .pop file.

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Slider } from "@hype/ui/components/slider";
import { cn } from "@hype/ui/lib/utils";
import { MinusIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import {
	clamp,
	type NumberRange,
	numberOf,
	numberText,
	stepText,
} from "@/lib/mvm/numbers";

import { FieldLabel, type FieldLook } from "./options/field-label";
import { TOUCH_ICON, TOUCH_ROW } from "./touch";

const thumb = (value: number | readonly number[]): number =>
	typeof value === "number" ? value : (value[0] ?? 0);

/** The step buttons and the box, without a visible label. */
export function Stepper({
	blank,
	id,
	name,
	onChange,
	range,
	start = 0,
	value,
}: {
	/** Shown in the empty box: what the game does without the key. */
	blank?: string;
	id?: string;
	/** What is counted, for the buttons' names. */
	name: string;
	onChange: (value: string) => void;
	range: NumberRange;
	/** Where the steps count from while the box is empty. */
	start?: number;
	value: string;
}) {
	const [typed, setTyped] = useState<string | null>(null);
	const at = numberOf(value) ?? start;
	const step = (direction: -1 | 1) => {
		setTyped(null);
		onChange(stepText(value, direction, range, start));
	};
	return (
		<div className="flex min-w-0 items-center gap-1 rounded-lg bg-tint">
			<Button
				aria-label={`Less: ${name}`}
				className={TOUCH_ICON}
				disabled={range.min !== undefined && at <= range.min}
				onClick={() => step(-1)}
				size="icon"
				variant="ghost"
			>
				<MinusIcon />
			</Button>
			<Input
				aria-label={id ? undefined : name}
				className={cn(
					"min-w-12 flex-1 bg-transparent px-1 text-center font-medium tabular-nums",
					TOUCH_ROW
				)}
				id={id}
				// The number pad of an iPhone has no minus.
				inputMode={(range.min ?? -1) < 0 ? undefined : "decimal"}
				onBlur={() => setTyped(null)}
				onChange={(event) => {
					setTyped(event.target.value);
					onChange(event.target.value);
				}}
				placeholder={blank}
				value={typed ?? value}
			/>
			<Button
				aria-label={`More: ${name}`}
				className={TOUCH_ICON}
				disabled={range.max !== undefined && at >= range.max}
				onClick={() => step(1)}
				size="icon"
				variant="ghost"
			>
				<PlusIcon />
			</Button>
		</div>
	);
}

export function NumberField({
	blank,
	label,
	onChange,
	range = { min: 0 },
	says,
	slider,
	start = 0,
	value,
	...look
}: FieldLook & {
	blank?: string;
	onChange: (value: string) => void;
	range?: NumberRange;
	/** The value in words, beside the label: "+50% damage bonus". */
	says?: (value: string) => ReactNode;
	/** The usual values: a slider goes over them. */
	slider?: Required<NumberRange>;
	start?: number;
	value: string;
}) {
	const id = useId();
	// A drag is written once, when it ends: every change saves the draft.
	const [sliding, setSliding] = useState<number | null>(null);
	const shown = sliding === null ? value : numberText(sliding);
	return (
		<div className="grid min-w-0 content-start gap-1.5">
			<FieldLabel {...look} htmlFor={id} label={label}>
				{says ? (
					<output
						className="ml-auto text-right font-medium text-muted-foreground text-xs"
						htmlFor={id}
					>
						{says(shown)}
					</output>
				) : null}
			</FieldLabel>
			<Stepper
				blank={blank}
				id={id}
				name={label}
				onChange={onChange}
				range={range}
				start={start}
				value={shown}
			/>
			{slider ? (
				<Slider
					className="py-2"
					max={slider.max}
					min={slider.min}
					onValueChange={(next) => setSliding(thumb(next))}
					onValueCommitted={(next) => {
						setSliding(null);
						onChange(numberText(thumb(next)));
					}}
					step={slider.step}
					thumbLabel={label}
					value={[clamp(sliding ?? numberOf(value) ?? start, slider)]}
				/>
			) : null}
		</div>
	);
}
