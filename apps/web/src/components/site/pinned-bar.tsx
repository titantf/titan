import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * The search, sort and filters of a long list, on screen however far the list
 * is scrolled (#4589). It stays inside its parent: put it straight into the box
 * that also holds the list. On a phone it reaches both edges of the screen.
 * The page keeps 3.5rem at the top free of what gets the focus (globals.css), so
 * the bar's own controls count as that much lower: the focus moves no page.
 */
export function PinnedBar({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"sticky top-[env(safe-area-inset-top)] z-20 bg-background py-2 max-md:page-bleed md:-mx-2 md:rounded-b-xl md:px-2 [&_:is(a,button,input)]:-scroll-mt-14 [&_:is(a,button,input)]:scroll-mb-14",
				className
			)}
			data-pinned-bar=""
		>
			{children}
		</div>
	);
}
