import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { formatNumber } from "@/lib/format";

export interface GalleryTab {
	current: boolean;
	href: Route;
	title: string;
	total: number;
}

/**
 * Top of a picture wall: the two walls as tabs, then the title cut out of
 * the pictures themselves (`montage`: three rows of screenshots that drift
 * behind the letters; plain text without it), and one line of what this is.
 */
export function GalleryHero({
	title,
	montage,
	tabs,
	children,
}: {
	title: string;
	/** Address of the montage picture of this wall. */
	montage?: string;
	tabs: GalleryTab[];
	/** The description under the title. */
	children: ReactNode;
}) {
	return (
		<header className="space-y-5 pb-6">
			<nav aria-label="Picture walls" className="flex flex-wrap gap-1.5">
				{tabs.map((tab) => (
					<Link
						aria-current={tab.current ? "page" : undefined}
						className={cn(
							"inline-flex h-8 items-center gap-2 rounded-lg px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
							tab.current
								? "bg-foreground text-background"
								: "bg-tint text-foreground hover:bg-tint-strong"
						)}
						href={tab.href}
						key={tab.title}
						scroll={false}
					>
						{tab.title}
						<span className="text-xs tabular-nums opacity-70">
							{formatNumber(tab.total)}
						</span>
					</Link>
				))}
			</nav>
			<h1
				className="gallery-title w-fit max-w-full text-balance font-display font-extrabold text-[clamp(3.25rem,13.5vw,11rem)] uppercase leading-[0.95]"
				data-montage={montage ? "" : undefined}
				style={
					montage
						? ({ "--montage": `url("${montage}")` } as CSSProperties)
						: undefined
				}
			>
				{title}
			</h1>
			<div className="max-w-2xl space-y-1 text-[15px] text-muted-foreground">
				{children}
			</div>
		</header>
	);
}
