import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { Num } from "@/components/core/num";

/*
 * The one filter chip of the player pages: a round pill, tinted while off and
 * in the text colour while on. The weight stays the same, so a press never
 * moves the chips beside it. No "use client": server pages draw the link
 * form, and a chip on any page takes the same classes.
 */

type ChipSize = "default" | "sm";

const SIZES: Record<ChipSize, string> = {
	default: "h-8 px-3 text-sm",
	sm: "h-6 px-2.5 text-xs",
};

/**
 * The look alone, for a chip that opens something (the country picker).
 * `group/button` is the mark touch-area.css looks for: on a touch screen the
 * chip then takes a tap a little outside its edge too.
 */
export function filterChipClass(
	on: boolean,
	size: ChipSize = "default",
	className?: string
): string {
	return cn(
		"group/button inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
		SIZES[size],
		on
			? "bg-foreground text-background"
			: "bg-tint text-foreground hover:bg-tint-strong",
		className
	);
}

interface FilterChipProps
	extends Omit<ComponentProps<"button">, "aria-pressed" | "type"> {
	/** How many rows it would show, after its name. */
	count?: number;
	pressed: boolean;
	/** "sm" for the long rows of item types. */
	size?: ChipSize;
}

/** A filter that is on or off, or one choice of a row. */
export function FilterChip({
	children,
	className,
	count,
	pressed,
	size,
	...props
}: FilterChipProps) {
	return (
		<button
			{...props}
			aria-pressed={pressed}
			className={filterChipClass(pressed, size, className)}
			type="button"
		>
			{children}
			{count === undefined ? null : (
				<span
					className={cn(
						"text-xs tabular-nums",
						pressed ? "opacity-80" : "text-muted-foreground"
					)}
				>
					<Num value={count} />
				</span>
			)}
		</button>
	);
}

/** One choice of a row where each choice has an address of its own. */
export function FilterChipLink({
	active,
	children,
	href,
}: {
	active: boolean;
	children: ReactNode;
	href: string;
}) {
	return (
		<Link
			aria-current={active ? "page" : undefined}
			className={filterChipClass(active)}
			href={href as Route}
			scroll={false}
		>
			{children}
		</Link>
	);
}
