// The top of a wishlist and its place while it loads (#4987).
import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

/** The name of the list, a line about it, and what goes beside them. */
export function WishHeading({
	children,
	line,
	picture,
	title,
}: {
	children?: ReactNode;
	line: ReactNode;
	picture?: ReactNode;
	title: string;
}) {
	return (
		<header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
			<div className="flex min-w-0 items-center gap-3">
				{picture}
				<div className="min-w-0">
					<h2 className="break-words font-display font-extrabold text-2xl uppercase leading-tight">
						{title}
					</h2>
					<p className="text-muted-foreground text-sm">{line}</p>
				</div>
			</div>
			{children}
		</header>
	);
}

export function WishSkeleton() {
	return (
		<div className="space-y-4">
			<span className="sr-only">Loading the wishlist</span>
			<Skeleton className="h-12 w-64 max-w-full" />
			<div className="space-y-2">
				<Skeleton className="h-72 w-full rounded-xl md:h-48" />
				{["a", "b", "c"].map((row) => (
					<Skeleton className="h-32 w-full rounded-xl md:h-20" key={row} />
				))}
			</div>
		</div>
	);
}
