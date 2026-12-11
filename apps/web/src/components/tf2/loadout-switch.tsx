// The loadout page's two halves: what you wear on Titan, and the TF2
// builder. Bigger than a tab row and shaped differently on purpose, so it
// never reads as one more row next to the A to H presets under it. Each half
// is its name alone: nothing under it explains the page.

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

export type LoadoutHalf = "titan" | "tf2";

const HALVES: readonly {
	href: Route;
	id: LoadoutHalf;
	name: string;
}[] = [
	{ href: "/loadout", id: "titan", name: "Titan loadout" },
	{ href: "/loadout?tab=tf2", id: "tf2", name: "TF2 builder" },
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
				"grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1 sm:inline-grid sm:min-w-[28rem]",
				className
			)}
		>
			{HALVES.map((half) => (
				<Link
					aria-current={half.id === at ? "page" : undefined}
					className="min-w-0 rounded-xl px-3 py-2 outline-none transition-colors hover:bg-background/60 focus-visible:ring-3 focus-visible:ring-ring aria-[current=page]:bg-background aria-[current=page]:shadow-sm sm:px-4 sm:py-2.5"
					href={half.href}
					key={half.id}
					prefetch={false}
					scroll={false}
				>
					<span className="block truncate text-center font-display font-extrabold text-base uppercase leading-tight sm:text-lg">
						{half.name}
					</span>
				</Link>
			))}
		</nav>
	);
}
