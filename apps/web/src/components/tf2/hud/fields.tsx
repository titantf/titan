"use client";

// The builder's small fields: a labelled row, a colour (swatches, a picker
// and the hex), a whole number that keeps to its range, and a text field
// that only takes what a HUD file can hold.

import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { RotateCcwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import type { KeyDownLike } from "@/lib/keys";
import { isSubmitEnter } from "@/lib/keys";
import { SWATCHES } from "@/lib/tf2/hud/look";

export function Field({
	children,
	className,
	htmlFor,
	label,
}: {
	children: ReactNode;
	className?: string;
	htmlFor?: string;
	label: string;
}) {
	return (
		<div className={cn("flex min-h-8 items-center gap-3 text-sm", className)}>
			<label className="text-muted-foreground w-28 shrink-0" htmlFor={htmlFor}>
				{label}
			</label>
			<div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
		</div>
	);
}

/** Puts a value back to TF2's; shown only while the layout sets one. */
export function ResetButton({
	label,
	onReset,
}: {
	label: string;
	onReset: () => void;
}) {
	return (
		<button
			aria-label={label}
			className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring grid size-7 shrink-0 place-items-center rounded-lg outline-none focus-visible:ring-3"
			onClick={onReset}
			title={label}
			type="button"
		>
			<RotateCcwIcon className="size-3.5" />
		</button>
	);
}

const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;

/** A typed colour, with or without its #, as the layout keeps it; undefined when it is not one. */
export function readHex(text: string): string | undefined {
	const trimmed = text.trim();
	const hex = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
	return HEX.test(hex) ? hex.toLowerCase() : undefined;
}

/** A text field that commits on Enter or when it loses focus. */
export function useDraft(value: string, commit: (text: string) => boolean) {
	const [draft, setDraft] = useState(value);
	const [bad, setBad] = useState(false);
	useEffect(() => {
		setDraft(value);
		setBad(false);
	}, [value]);
	const done = () => {
		if (draft === value) {
			setBad(false);
			return;
		}
		setBad(!commit(draft));
	};
	return {
		"aria-invalid": bad || undefined,
		onBlur: done,
		onChange: (event: { target: { value: string } }) =>
			setDraft(event.target.value),
		onKeyDown: (event: KeyDownLike) => {
			if (isSubmitEnter(event)) {
				done();
			}
		},
		value: draft,
	};
}

export function ColourField({
	fallback,
	label,
	onChange,
	value,
}: {
	/** What TF2 draws when the layout sets nothing, as CSS. */
	fallback?: string;
	label: string;
	onChange: (hex: string | undefined) => void;
	value: string | undefined;
}) {
	const id = useId();
	const shown = value ?? fallback;
	const draft = useDraft(value ?? "", (text) => {
		if (text.trim() === "") {
			onChange(undefined);
			return true;
		}
		const hex = readHex(text);
		if (hex) {
			onChange(hex);
		}
		return Boolean(hex);
	});
	return (
		<Field htmlFor={id} label={label}>
			<span
				className="ring-border relative size-7 shrink-0 overflow-hidden rounded-lg ring-1"
				style={{ background: shown }}
			>
				<input
					aria-label={`${label}, pick a colour`}
					className="absolute inset-0 size-full cursor-pointer opacity-0"
					onChange={(event) => onChange(event.target.value)}
					type="color"
					value={(value ?? "#ffffff").slice(0, 7)}
				/>
			</span>
			<Input
				className="h-8 w-28 font-mono text-xs"
				id={id}
				maxLength={9}
				placeholder="TF2's"
				spellCheck={false}
				{...draft}
			/>
			<div className="hidden gap-1 sm:flex">
				{SWATCHES.map((swatch) => (
					<button
						aria-label={swatch.name}
						aria-pressed={value === swatch.hex}
						className="ring-border focus-visible:ring-ring aria-pressed:ring-primary size-5 rounded-full ring-1 outline-none focus-visible:ring-3 aria-pressed:ring-2"
						key={swatch.hex}
						onClick={() => onChange(swatch.hex)}
						style={{ background: swatch.hex }}
						title={swatch.name}
						type="button"
					/>
				))}
			</div>
			{value ? (
				<ResetButton
					label={`${label}: back to TF2's`}
					onReset={() => onChange(undefined)}
				/>
			) : null}
		</Field>
	);
}

export function NumberField({
	label,
	max,
	min,
	onChange,
	value,
}: {
	label: string;
	max?: number;
	min?: number;
	onChange: (value: number) => void;
	value: number;
}) {
	const id = useId();
	const draft = useDraft(String(value), (text) => {
		const number = Number(text);
		const fits =
			text.trim() !== "" &&
			Number.isFinite(number) &&
			(min === undefined || number >= min) &&
			(max === undefined || number <= max);
		if (fits) {
			onChange(number);
		}
		return fits;
	});
	return (
		<Field htmlFor={id} label={label}>
			<Input
				className="h-8 w-24 tabular-nums"
				id={id}
				inputMode="decimal"
				{...draft}
			/>
			{min !== undefined && max !== undefined ? (
				<span className="text-muted-foreground text-xs tabular-nums">
					{min} to {max}
				</span>
			) : null}
		</Field>
	);
}

const QUOTE = /["\p{Cc}]/gu;

/** Text without what a HUD file cannot hold (quotes, control characters). */
export function safeText(text: string): string {
	return text.replace(QUOTE, "");
}

export function TextField({
	label,
	maxLength,
	onChange,
	value,
}: {
	label: string;
	maxLength: number;
	onChange: (value: string) => void;
	value: string;
}) {
	const id = useId();
	const draft = useDraft(value, (text) => {
		onChange(safeText(text).slice(0, maxLength));
		return true;
	});
	return (
		<Field htmlFor={id} label={label}>
			<Input className="h-8" id={id} maxLength={maxLength} {...draft} />
		</Field>
	);
}
