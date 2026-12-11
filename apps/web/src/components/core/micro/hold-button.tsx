"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

const HOLD_MS = 900;

/**
 * A button for an action that can't be undone: press and hold it while a
 * fill rises across it, and the action runs when the fill is full. Letting
 * go early drains it back. Works with the pointer and with Space or Enter
 * held down. Styles: `.hold-button` in micro.css.
 */
export function HoldButton({
	children,
	className,
	disabled,
	onConfirm,
	holdMs = HOLD_MS,
	...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "children"> & {
	children: ReactNode;
	onConfirm: () => void;
	holdMs?: number;
}) {
	const [holding, setHolding] = useState(false);
	const [done, setDone] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	const doneTimer = useRef<number | undefined>(undefined);

	useEffect(
		() => () => {
			window.clearTimeout(timer.current);
			window.clearTimeout(doneTimer.current);
		},
		[]
	);

	const start = () => {
		if (disabled || holding) {
			return;
		}
		setHolding(true);
		timer.current = window.setTimeout(() => {
			setHolding(false);
			setDone(true);
			doneTimer.current = window.setTimeout(() => setDone(false), 700);
			onConfirm();
		}, holdMs);
	};
	const stop = () => {
		window.clearTimeout(timer.current);
		setHolding(false);
	};

	return (
		<Button
			{...props}
			className={cn("hold-button", className)}
			data-done={done ? "" : undefined}
			data-holding={holding ? "" : undefined}
			disabled={disabled}
			onContextMenu={(e) => e.preventDefault()}
			onKeyDown={(e) => {
				if ((e.key === " " || e.key === "Enter") && !e.repeat) {
					e.preventDefault();
					start();
				}
			}}
			onKeyUp={(e) => {
				if (e.key === " " || e.key === "Enter") {
					stop();
				}
			}}
			onPointerCancel={stop}
			onPointerDown={(e) => {
				if (e.button === 0) {
					start();
				}
			}}
			onPointerLeave={stop}
			onPointerUp={stop}
			style={{ "--hold-ms": `${holdMs}ms` } as CSSProperties}
		>
			<span aria-hidden="true" className="hold-button-fill" />
			<span className="relative inline-flex items-center gap-[inherit]">
				{children}
			</span>
			<span className="sr-only">(press and hold)</span>
		</Button>
	);
}
