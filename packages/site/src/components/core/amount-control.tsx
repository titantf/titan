"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { clampAmount, type Hold, startHold, wholeAmount } from "@/lib/amount";
import { isSubmitEnter } from "@/lib/keys";

/**
 * How many: type it, "-" and "+" (hold them to go faster), or "Max". Every
 * place that sells more than one of something uses this one. It only changes
 * a number on the page and sends nothing: the page sends the number once,
 * with Buy (#1823).
 */
export function AmountControl({
	className,
	disabled = false,
	id,
	label,
	limit,
	min = 1,
	most,
	onChange,
	size = "default",
	value,
}: {
	className?: string;
	disabled?: boolean;
	/** The box's id, for a visible `Label`. */
	id?: string;
	/** What is counted, for screen readers: "How many Sandviches". */
	label: string;
	/** The most that can be picked. */
	limit: number;
	min?: number;
	/** What "Max" picks: what the player can pay for. No "Max" without it. */
	most?: number;
	onChange: (value: number) => void;
	/** "sm" fits a grid tile. */
	size?: "default" | "sm";
	value: number;
}) {
	// What is in the box while it is typed in: it may be empty for a moment.
	const [typed, setTyped] = useState<string | null>(null);
	// Presses can come faster than the page draws: count from here.
	const latest = useRef(value);
	const hold = useRef<Hold | null>(null);
	const held = useRef<boolean>(false);
	useEffect(() => {
		latest.current = value;
	}, [value]);
	useEffect(
		() => () => {
			hold.current?.stop();
		},
		[]
	);

	/** Picks `next`; false when the number is at that end now. */
	const pick = (next: number) => {
		const amount = clampAmount(next, min, limit);
		setTyped(null);
		if (amount !== latest.current) {
			latest.current = amount;
			onChange(amount);
		}
		return amount === next && amount > min && amount < limit;
	};
	const letGo = () => {
		if (hold.current?.stop()) {
			held.current = true;
		}
		hold.current = null;
	};
	const stepper = (direction: -1 | 1) => ({
		onClick: (e: { detail: number }) => {
			// A hold ends with a click of its own; a key's click has no detail.
			const ended = held.current && e.detail !== 0;
			held.current = false;
			if (!ended) {
				pick(latest.current + direction);
			}
		},
		onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
		onPointerCancel: letGo,
		onPointerDown: (e: { button: number }) => {
			letGo();
			held.current = false;
			if (e.button === 0) {
				hold.current = startHold((steps) =>
					pick(latest.current + direction * steps)
				);
			}
		},
		onPointerLeave: letGo,
		onPointerUp: letGo,
	});

	const small = size === "sm";
	const button = cn(
		"touch-manipulation",
		small ? "max-md:size-9" : "max-md:size-11"
	);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset needs a visible legend and resets the layout
		<div
			aria-label={label}
			className={cn("flex min-w-0 flex-wrap gap-1", className)}
			data-slot="amount-control"
			role="group"
		>
			<div className="flex min-w-0 flex-1 basis-28 items-center gap-1">
				<Button
					{...stepper(-1)}
					aria-label="One less"
					className={button}
					disabled={disabled || value <= min}
					size={small ? "icon-sm" : "icon"}
					type="button"
					variant="outline"
				>
					<MinusIcon />
				</Button>
				<Input
					aria-label={label}
					autoComplete="off"
					className={cn(
						"min-w-10 flex-1 px-1 text-center tabular-nums",
						small ? "h-7 max-md:h-9" : "max-md:h-11"
					)}
					disabled={disabled}
					id={id}
					inputMode="numeric"
					onBlur={() => setTyped(null)}
					onChange={(e) => {
						const text = wholeAmount(e.target.value);
						const wanted = Number(text);
						if (text === "" || !(wanted >= min)) {
							// Not a number to buy yet: the last one stays.
							setTyped(text);
							return;
						}
						pick(wanted);
						if (text.endsWith(".") && wanted <= limit) {
							// The point stays in the box, or the 5 of "1.5" makes 15.
							setTyped(text);
						}
					}}
					onFocus={(e) => e.target.select()}
					onKeyDown={(e) => {
						if (e.key === "ArrowUp" || e.key === "ArrowDown") {
							e.preventDefault();
							pick(latest.current + (e.key === "ArrowUp" ? 1 : -1));
						} else if (isSubmitEnter(e)) {
							setTyped(null);
						}
					}}
					type="text"
					value={typed ?? String(value)}
				/>
				<Button
					{...stepper(1)}
					aria-label="One more"
					className={button}
					disabled={disabled || value >= limit}
					size={small ? "icon-sm" : "icon"}
					type="button"
					variant="outline"
				>
					<PlusIcon />
				</Button>
			</div>
			{most === undefined ? null : (
				<Button
					className={cn(
						small ? "flex-1 max-md:h-9" : "max-md:h-11",
						"touch-manipulation"
					)}
					disabled={disabled || most < min || value === most}
					onClick={() => pick(most)}
					size={small ? "sm" : "default"}
					type="button"
					variant="outline"
				>
					Max
				</Button>
			)}
		</div>
	);
}
