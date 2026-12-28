"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";

export interface MoreTab {
	active: boolean;
	href: string;
	onClick?: (event: MouseEvent) => void;
	/** It did not fit in the bar. */
	putAway: boolean;
	title: ReactNode;
}

/* The menu loads on the button's first press. */
const loadPopup = () => import("./sub-nav-more-popup");
const SubNavMorePopup = lazy(() =>
	loadPopup().then((m) => ({ default: m.SubNavMorePopup }))
);
const preloadPopup = preloadChunk(loadPopup);

/**
 * The "More" button at the end of a tab bar (#3638). On iPad and desktop it
 * holds the tabs that do not fit, and is not there when they all do. On a
 * phone, where the bar itself scrolls, it opens all of them as a drawer.
 */
export function SubNavMore({
	label,
	scroll,
	tabs,
}: {
	/** The name of the bar. */
	label: string;
	scroll: boolean;
	tabs: MoreTab[];
}) {
	const trigger = (
		<button
			className={cn(
				"group/button inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-2 text-muted-foreground -outline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 aria-expanded:text-foreground",
				!tabs.some(({ putAway }) => putAway) && "md:hidden"
			)}
			data-more-tabs=""
			type="button"
		>
			More
			<ChevronDownIcon aria-hidden="true" className="size-4" />
		</button>
	);
	return (
		<LazyMenu
			popup={
				<SubNavMorePopup
					label={label}
					scroll={scroll}
					tabs={tabs}
					trigger={trigger}
				/>
			}
			preload={preloadPopup}
			trigger={trigger}
		/>
	);
}
