import type { CollectionCard as CollectionCardData } from "@hype/contracts/workshop-social";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { CollectionCard } from "./collection-card";

/**
 * The "Featured" row: collections picked by staff, on a band in the
 * player's accent. `limit` trims it (the workshop home shows one row);
 * `showAll` adds the way to every collection.
 */
export function FeaturedCollectionsRow({
	collections,
	limit,
	showAll = false,
}: {
	collections: CollectionCardData[];
	limit?: number;
	/** Link to /workshop/collections (off on that page itself). */
	showAll?: boolean;
}) {
	const shown = limit ? collections.slice(0, limit) : collections;
	if (shown.length === 0) {
		return null;
	}
	return (
		<section
			aria-labelledby="featured-collections"
			className="rounded-2xl bg-brand/10 p-3 sm:p-4"
		>
			<div className="mb-3 flex flex-wrap items-end justify-between gap-2 px-1">
				<div className="space-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="featured-collections"
					>
						Featured collections
					</h2>
					<p className="text-muted-foreground text-sm">
						Picked by the titan.tf staff.
					</p>
				</div>
				{showAll ? (
					<Link
						className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
						href="/workshop/collections"
					>
						All collections
					</Link>
				) : null}
			</div>
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
				{shown.map((card) => (
					<CollectionCard card={card} key={card.id} level={3} priority />
				))}
			</div>
		</section>
	);
}
