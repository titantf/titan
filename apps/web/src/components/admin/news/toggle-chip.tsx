"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * An on/off filter in the shape of the kit's filter chips ("Series only",
 * "Pinned only"). A toggle button to assistive tech; the check mark shows
 * the state, so it does not depend on colour alone.
 */
export function ToggleChip({
	children,
	onChange,
	pressed,
}: {
	children: ReactNode;
	onChange: (pressed: boolean) => void;
	pressed: boolean;
}) {
	return (
		<button
			aria-pressed={pressed}
			className={cn(
				"flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				pressed
					? "bg-foreground text-background"
					: "bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground"
			)}
			onClick={() => onChange(!pressed)}
			type="button"
		>
			{pressed ? <CheckIcon aria-hidden className="size-3.5" /> : null}
			{children}
		</button>
	);
}
