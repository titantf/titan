"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { TapTip } from "@/components/mvm/options/tip";
import { TAP_LINE } from "@/lib/tap-area";

/**
 * A badge, a code or a number of a server that says more in a hint: hover,
 * focus or tap it. Not inside a link or a button, because it is one.
 */
export function TapHint({
	children,
	className,
	label,
	tip,
	tipClassName,
}: {
	children: ReactNode;
	className?: string;
	/** Its name, where `children` has no words of its own. */
	label?: string;
	tip: ReactNode;
	/** For the box of the hint. */
	tipClassName?: string;
}) {
	return (
		<TapTip className={tipClassName} tip={tip}>
			<button
				aria-label={label}
				className={cn(
					"inline-flex shrink-0 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
					TAP_LINE,
					className
				)}
				type="button"
			>
				{children}
			</button>
		</TapTip>
	);
}
