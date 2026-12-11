"use client";

import { cn } from "@hype/ui/lib/utils";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The copy icon that turns into a tick: the two sheets slide together and
 * fade, and the tick draws itself in the success colour. Styles: `.copy-check`
 * in index.css. Reduced motion: a plain swap.
 */
export function CopyCheckIcon({
	copied,
	className,
}: {
	copied: boolean;
	className?: string;
}) {
	return (
		<svg
			aria-hidden="true"
			className={cn("copy-check", className)}
			data-copied={copied ? "" : undefined}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="2"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<g className="copy-check-sheets">
				<rect
					className="copy-check-front"
					height="14"
					rx="2"
					width="14"
					x="8"
					y="8"
				/>
				<path
					className="copy-check-back"
					d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"
				/>
			</g>
			<path
				className="copy-check-tick"
				d="M5 12.5l4.5 4.5L19 7.5"
				pathLength="1"
			/>
		</svg>
	);
}

/**
 * Copy state for a button: `copy(text)` writes to the clipboard and holds
 * `copied` for 1.6 s. Returns false when the browser refused.
 */
export function useCopied(holdMs = 1600) {
	const [copied, setCopied] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	const copy = useCallback(
		async (text: string) => {
			try {
				await navigator.clipboard.writeText(text);
			} catch {
				return false;
			}
			setCopied(true);
			window.clearTimeout(timer.current);
			timer.current = window.setTimeout(() => setCopied(false), holdMs);
			return true;
		},
		[holdMs]
	);
	return { copied, copy };
}
