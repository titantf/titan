// The three views of the TF2 half of the loadout page, as links: Build (the
// builder), My loadouts and Browse. Each has its own address, so it can be
// shared or opened in a new tab. The pills are the Marketplace's section
// pills.

import { cn } from "@hype/ui/lib/utils";
import { BookmarkIcon, HammerIcon, UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

export type LoadoutView = "build" | "mine" | "browse";

export const BUILD_HREF = "/loadout?tab=tf2";
export const MINE_HREF = "/loadout?tab=tf2&view=mine";
export const BROWSE_HREF = "/loadout?tab=tf2&view=browse";

const VIEWS: readonly {
	href: string;
	icon: ReactNode;
	id: LoadoutView;
	name: string;
}[] = [
	{
		href: BUILD_HREF,
		icon: <HammerIcon aria-hidden />,
		id: "build",
		name: "Build",
	},
	{
		href: MINE_HREF,
		icon: <BookmarkIcon aria-hidden />,
		id: "mine",
		name: "My loadouts",
	},
	{
		href: BROWSE_HREF,
		icon: <UsersIcon aria-hidden />,
		id: "browse",
		name: "Browse",
	},
];

const PILL =
	"inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";
const ACTIVE = "bg-foreground text-background";
const IDLE = "bg-tint text-foreground hover:bg-tint-strong";

/** The view a `?view=` names; anything else is the builder. */
export function parseLoadoutView(
	view: string | string[] | undefined
): LoadoutView {
	return view === "mine" || view === "browse" ? view : "build";
}

export function LoadoutViews({
	at,
	className,
}: {
	at: LoadoutView;
	className?: string;
}) {
	return (
		<nav aria-label="TF2 loadouts" className={className}>
			<ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1">
				{VIEWS.map((view) => (
					<li key={view.id}>
						<Link
							aria-current={view.id === at ? "page" : undefined}
							className={cn(PILL, view.id === at ? ACTIVE : IDLE)}
							href={view.href as Route}
							prefetch={false}
							scroll={false}
						>
							{view.icon}
							{view.name}
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}
