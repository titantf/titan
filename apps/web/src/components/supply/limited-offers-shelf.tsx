"use client";

import type { SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { QueryError } from "@/components/site/query-state";

import { BuyDialog } from "./buy-dialog";
import { useLimitedOffers } from "./hooks";
import { OfferCard } from "./offer-card";

const STORE = "/supply" as Route;

/**
 * The Supply Store's limited offers that can be bought right now, as a shelf
 * for another page (the Marketplace's "Limited" row). It loads its own data
 * from GET /api/commerce/supply?limited=1 (`initial` seeds it from the
 * server), orders go through the Supply Store's own confirmation and buy
 * route, and it renders nothing when there is no limited offer on sale.
 */
export function LimitedOffersShelf({
	initial,
	title = "Limited",
	description = "Sold by Titan while stock or time lasts. Delivered to your inventory.",
	callbackURL = "/market",
	className,
}: {
	/** The same response fetched on the server, to render without a flash. */
	initial?: SupplyPage;
	title?: string;
	description?: string;
	/** Where "Sign in to order" returns to. */
	callbackURL?: string;
	className?: string;
}) {
	const { data: page, error, refetch } = useLimitedOffers(initial);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const reload = () => {
		refetch();
	};
	if (page && page.offers.length === 0) {
		return null;
	}
	const selected = page?.offers.find((o) => o.id === selectedId) ?? null;
	return (
		<section
			aria-labelledby="limited-offers-title"
			className={cn("space-y-3", className)}
		>
			<div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
				<div className="space-y-1">
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="limited-offers-title"
					>
						{title}
					</h2>
					<p className="text-muted-foreground text-sm">{description}</p>
				</div>
				<Button
					nativeButton={false}
					render={<Link href={STORE} />}
					size="sm"
					variant="outline"
				>
					Supply Store
				</Button>
			</div>
			{page || error ? null : (
				<div className="grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 md:grid-cols-3 lg:grid-cols-4">
					<Skeleton className="h-72 rounded-xl" />
					<Skeleton className="h-72 rounded-xl" />
				</div>
			)}
			{error && !page ? (
				<QueryError
					error={error}
					onRetry={reload}
					title="Couldn't load the limited offers"
				/>
			) : null}
			{page ? (
				<>
					<div
						className={cn(
							"grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 lg:grid-cols-4",
							// Four in rows of three would leave the last one alone.
							page.offers.length === 4 ? null : "md:grid-cols-3"
						)}
					>
						{page.offers.map((offer) => (
							<OfferCard
								compact
								key={offer.id}
								offer={offer}
								onExpire={reload}
								onOrder={(o) => setSelectedId(o.id)}
								serverNow={page.now}
							/>
						))}
					</div>
					<BuyDialog
						callbackURL={callbackURL}
						offer={selected}
						onClose={() => setSelectedId(null)}
						serverNow={page.now}
					/>
				</>
			) : null}
		</section>
	);
}
