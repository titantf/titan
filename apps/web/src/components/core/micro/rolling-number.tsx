"use client";

import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

interface Shown {
	dir?: "up" | "down";
	id: number;
	previous?: string;
	text: string;
	value: number;
}

/**
 * A number whose changed digits roll like a counter: up when it grows, down
 * when it shrinks. Unchanged digits stay still, and the first render does not
 * move. Styles: `.roll` in index.css. Screen readers get the plain text.
 */
export function RollingNumber({
	value,
	format = String,
	className,
}: {
	value: number;
	format?: (n: number) => string;
	className?: string;
}) {
	const text = format(value);
	const [shown, setShown] = useState<Shown>({ id: 0, text, value });
	let current = shown;
	if (shown.text !== text) {
		// Derived from the previous render (React's "adjust state on prop change").
		current = {
			dir: value >= shown.value ? "up" : "down",
			id: shown.id + 1,
			previous: shown.text,
			text,
			value,
		};
		setShown(current);
	}
	const { dir, id, previous } = current;
	// Digits line up from the right, like a counter's wheels.
	const before =
		previous === undefined
			? text
			: previous.padStart(text.length, " ").slice(-text.length);
	return (
		<span
			className={cn("roll", className)}
			data-dir={dir}
			// Stays mounted while empty, so a count that appears still rolls in.
			data-empty={text === "" ? "" : undefined}
		>
			<span className="sr-only">{text}</span>
			<span aria-hidden="true" className="roll-digits">
				{[...text].map((ch, i) => {
					const old = before[i];
					const moved = old !== ch;
					return (
						<span
							className="roll-digit"
							// Digits are positional; a new key restarts the roll.
							key={moved ? `${i}-${id}` : i}
						>
							{moved && old && old !== " " ? (
								<span className="roll-out">{old}</span>
							) : null}
							<span className={moved ? "roll-in" : undefined}>{ch}</span>
						</span>
					);
				})}
			</span>
		</span>
	);
}
