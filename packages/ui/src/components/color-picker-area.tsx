"use client";

import { cn } from "cn";
import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { type Hsva, hsvToRgb } from "../lib/color";

const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** Arrow keys move 1 step, Shift moves 10. */
function keyStep(event: KeyboardEvent): { s: number; v: number } | null {
	const step = event.shiftKey ? 10 : 1;
	switch (event.key) {
		case "ArrowLeft":
			return { s: -step, v: 0 };
		case "ArrowRight":
			return { s: step, v: 0 };
		case "ArrowUp":
			return { s: 0, v: step };
		case "ArrowDown":
			return { s: 0, v: -step };
		default:
			return null;
	}
}

/**
 * Saturation (across) and brightness (up) for the current hue. Drag with a
 * mouse, finger or pen, or use the arrow keys.
 */
export function ColorPickerArea({
	className,
	disabled,
	label,
	onChange,
	value,
}: {
	className?: string;
	disabled?: boolean;
	label: string;
	onChange: (next: Hsva) => void;
	value: Hsva;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const dragging = useRef(false);

	const moveTo = (clientX: number, clientY: number) => {
		const rect = ref.current?.getBoundingClientRect();
		if (!rect || rect.width === 0 || rect.height === 0) {
			return;
		}
		onChange({
			...value,
			s: clamp(((clientX - rect.left) / rect.width) * 100),
			v: clamp(100 - ((clientY - rect.top) / rect.height) * 100),
		});
	};

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (disabled) {
			return;
		}
		dragging.current = true;
		event.currentTarget.setPointerCapture(event.pointerId);
		event.currentTarget.focus();
		moveTo(event.clientX, event.clientY);
	};

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		if (dragging.current) {
			moveTo(event.clientX, event.clientY);
		}
	};

	const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
		dragging.current = false;
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	};

	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const step = keyStep(event);
		if (!step || disabled) {
			return;
		}
		event.preventDefault();
		onChange({
			...value,
			s: clamp(Math.round(value.s) + step.s),
			v: clamp(Math.round(value.v) + step.v),
		});
	};

	const hue = hsvToRgb({ a: 1, h: value.h, s: 100, v: 100 });
	const saturation = Math.round(value.s);
	const brightness = Math.round(value.v);

	return (
		<div
			aria-disabled={disabled || undefined}
			aria-label={label}
			aria-valuemax={100}
			aria-valuemin={0}
			aria-valuenow={saturation}
			aria-valuetext={`Saturation ${saturation}%, brightness ${brightness}%`}
			className={cn(
				"relative h-36 w-full shrink-0 cursor-crosshair touch-none rounded-md outline-none ring-1 ring-border focus-visible:ring-3 focus-visible:ring-ring",
				disabled && "pointer-events-none opacity-50",
				className
			)}
			data-slot="color-picker-area"
			onKeyDown={onKeyDown}
			onLostPointerCapture={() => {
				dragging.current = false;
			}}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			ref={ref}
			role="slider"
			style={{
				background: `linear-gradient(to bottom, transparent, #000), linear-gradient(to right, #fff, rgb(${hue.r} ${hue.g} ${hue.b}))`,
				forcedColorAdjust: "none",
			}}
			tabIndex={disabled ? -1 : 0}
		>
			<span
				aria-hidden
				className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
				style={{ left: `${value.s}%`, top: `${100 - value.v}%` }}
			/>
		</div>
	);
}
