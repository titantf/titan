"use client";

import { Button } from "@hype/ui/components/button";
import { EllipsisIcon } from "lucide-react";
import type { ComponentProps } from "react";

/**
 * The small "…" button that opens an actions menu. One component for the
 * menu's trigger and for the stand-in a LazyMenu draws before the menu's code
 * is in, so both look the same.
 */
export function ActionsButton({
	label,
	...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "children"> & {
	label: string;
}) {
	return (
		<Button aria-label={label} size="icon-xs" variant="ghost" {...props}>
			<EllipsisIcon />
		</Button>
	);
}
