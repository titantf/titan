"use client";

// One choice of a set the TF2 tools offer (a class, a set, a clip, a look):
// a filled button that turns Titan blue while it is the one picked.

import { cn } from "@hype/ui/lib/utils";
import type { ComponentProps } from "react";

export const CHOICE =
	"min-w-0 rounded-lg bg-card text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-primary aria-pressed:text-primary-foreground";

export function Choice({
	className,
	on,
	...props
}: Omit<ComponentProps<"button">, "type"> & { on: boolean }) {
	return (
		<button
			aria-pressed={on}
			className={cn(CHOICE, className)}
			type="button"
			{...props}
		/>
	);
}
