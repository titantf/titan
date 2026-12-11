"use client";

import { cn } from "@hype/ui/lib/utils";
import type { RefObject } from "react";
import { useState } from "react";

import {
	CODE_LENGTH,
	cleanCode,
	codeBoxes,
	isCompleteCode,
} from "./code-input";

/**
 * Keep a lone caret behind the last digit: digits are never put in mid-code.
 * A selection is left alone, so select-all then typing or pasting replaces
 * the whole code.
 */
const caretToEnd = (input: HTMLInputElement) => {
	const end = input.value.length;
	if (
		input.selectionStart === input.selectionEnd &&
		input.selectionStart !== end
	) {
		input.setSelectionRange(end, end);
	}
};

/**
 * The 6-digit code field. One real input lies over six drawn boxes, so a
 * paste ("123 456"), the phone's code suggestion and a screen reader all work
 * as with any text field. `onComplete` fires when the sixth digit arrives.
 * No `maxLength`: the browser would cut a pasted "123 456" to "123 45".
 */
export function CodeBoxes({
	id,
	value,
	onChange,
	onComplete,
	disabled = false,
	invalid = false,
	describedBy,
	inputRef,
	autoFocus = false,
	className,
}: {
	id: string;
	value: string;
	onChange: (value: string) => void;
	onComplete?: (value: string) => void;
	disabled?: boolean;
	invalid?: boolean;
	/** Id of the hint or error line that belongs to the field. */
	describedBy?: string;
	inputRef?: RefObject<HTMLInputElement | null>;
	autoFocus?: boolean;
	/** Placement of the row of boxes (centred by default). */
	className?: string;
}) {
	const [focused, setFocused] = useState(false);
	const boxes = codeBoxes(value, focused && !disabled);
	return (
		<div className={cn("relative mx-auto w-fit", className)}>
			<div aria-hidden="true" className="flex items-center gap-1.5 sm:gap-2">
				{boxes.map((box, i) => (
					<span
						className={cn(
							"bg-input font-display flex h-14 w-11 items-center justify-center rounded-xl text-3xl font-extrabold tabular-nums transition-shadow sm:h-16 sm:w-12",
							i === CODE_LENGTH / 2 && "ml-2 sm:ml-3",
							box.active && "ring-ring ring-2",
							invalid && !box.active && "ring-destructive/70 ring-2",
							disabled && "opacity-60"
						)}
						// biome-ignore lint/suspicious/noArrayIndexKey: six fixed boxes, the index is the identity
						key={i}
					>
						{box.char}
						{box.active && !box.char ? (
							<span className="bg-foreground h-7 w-0.5 animate-pulse rounded-full motion-reduce:animate-none" />
						) : null}
					</span>
				))}
			</div>
			<input
				aria-describedby={describedBy}
				aria-invalid={invalid || undefined}
				autoComplete="one-time-code"
				autoCorrect="off"
				autoFocus={autoFocus}
				className="absolute inset-0 size-full cursor-text rounded-xl bg-transparent text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent disabled:cursor-not-allowed"
				disabled={disabled}
				id={id}
				inputMode="numeric"
				onBlur={() => setFocused(false)}
				onChange={(e) => {
					const next = cleanCode(e.target.value);
					onChange(next);
					if (next !== value && isCompleteCode(next)) {
						onComplete?.(next);
					}
				}}
				onClick={(e) => caretToEnd(e.currentTarget)}
				onFocus={(e) => {
					setFocused(true);
					caretToEnd(e.currentTarget);
				}}
				onSelect={(e) => caretToEnd(e.currentTarget)}
				pattern="[0-9]*"
				ref={inputRef}
				spellCheck={false}
				type="text"
				value={value}
			/>
		</div>
	);
}
