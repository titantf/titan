"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useState } from "react";

/**
 * Wraps a toggle's icon (bookmark, favourite). When it turns on, the icon
 * dips, springs past full size and throws a thin ring; turning off just
 * settles. Nothing moves on first render. `fill` fills the outline while on.
 * Styles: `.pop-icon` in micro.css.
 */
export function PopIcon({
	on,
	fill = false,
	children,
	className,
}: {
	on: boolean;
	fill?: boolean;
	children: ReactNode;
	className?: string;
}) {
	const [seen, setSeen] = useState({ on, pops: 0 });
	let { pops } = seen;
	if (seen.on !== on) {
		pops = on ? pops + 1 : pops;
		setSeen({ on, pops });
	}
	return (
		<span
			aria-hidden="true"
			className={cn("pop-icon", className)}
			data-fill={fill && on ? "" : undefined}
			data-pop={pops > 0 && on ? "" : undefined}
			// A new key replays the pop on each turn-on.
			key={pops}
		>
			{children}
		</span>
	);
}
