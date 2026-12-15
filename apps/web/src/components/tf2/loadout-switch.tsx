// The loadout page's three parts: what you wear on Titan, the cosmetics you
// earn by playing (stances, taunts, avatars, unusual effects), and the TF2
// builder. Bigger than a tab row and shaped differently on purpose, so it
// never reads as one more row next to the A to H presets under it. Each part
// is its name alone: nothing under it explains the page. A phone is too narrow
// for the full names, so there each part shows a short one, and Cosmetics, the
// longest, takes the width it needs while the other two share the rest.

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

export type LoadoutHalf = "titan" | "cosmetics" | "tf2";

const HALVES: readonly {
	href: Route;
	id: LoadoutHalf;
	name: string;
	short: string;
}[] = [
	{ href: "/loadout", id: "titan", name: "Titan loadout", short: "Titan" },
	{
		href: "/loadout?tab=cosmetics",
		id: "cosmetics",
		name: "Cosmetics",
		short: "Cosmetics",
	},
	{ href: "/loadout?tab=tf2", id: "tf2", name: "TF2 builder", short: "TF2" },
];

export function LoadoutSwitch({
	at,
	className,
}: {
	at: LoadoutHalf;
	className?: string;
}) {
	return (
		<nav
			aria-label="Loadout"
			className={cn(
				"grid grid-cols-[1fr_auto_1fr] gap-1 rounded-2xl bg-muted p-1 sm:inline-grid sm:min-w-[36rem] sm:grid-cols-3",
				className
			)}
		>
			{HALVES.map((half) => (
				<Link
					aria-current={half.id === at ? "page" : undefined}
					aria-label={half.name}
					className="min-w-0 rounded-xl px-1.5 py-2 outline-none transition-colors hover:bg-background/60 focus-visible:ring-3 focus-visible:ring-ring aria-[current=page]:bg-background aria-[current=page]:shadow-sm sm:px-4 sm:py-2.5"
					href={half.href}
					key={half.id}
					prefetch={false}
					scroll={false}
				>
					<span className="block truncate text-center font-display font-extrabold text-sm uppercase leading-tight sm:text-lg">
						<span className="sm:hidden">{half.short}</span>
						<span className="hidden sm:inline">{half.name}</span>
					</span>
				</Link>
			))}
		</nav>
	);
}
