"use client";

import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { PackageCheckIcon, TruckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { countLabel } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { BuyDialog } from "./buy-dialog";
import { useSupplyPage } from "./hooks";
import { MyOrders } from "./my-orders";
import { OfferCard } from "./offer-card";
import { ExpPacksShelf, GiftsShelf, Shelf } from "./standing-shelves";
import { TimeLeft } from "./time-left";

const ORDERS = "/supply/orders" as Route;

/** Limited by stock or by time, or only sold here: the Exclusives shelf. */
const isExclusive = (offer: SupplyOffer) =>
	offer.exclusive || offer.stock !== null || offer.endsAt !== null;

/** The strip under the title: what is on its way to the player. */
function WaitingStrip({
	page,
	signedIn,
	onArrive,
}: {
	page: SupplyPage;
	signedIn: boolean;
	onArrive: () => void;
}) {
	if (!signedIn) {
		return (
			<div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
				<p className="text-sm">
					Anyone can look around. Sign in to order and to follow your
					deliveries.
				</p>
				<Button
					nativeButton={false}
					render={<a href={steamSignInUrl("/supply")} />}
					size="sm"
				>
					Sign in
				</Button>
			</div>
		);
	}
	const { waiting } = page;
	if (!waiting || waiting.count === 0) {
		return (
			<div className="bg-card flex items-center gap-3 rounded-xl px-4 py-3">
				<PackageCheckIcon
					aria-hidden
					className="text-muted-foreground size-5 shrink-0"
				/>
				<p className="text-sm">
					Nothing is on its way to you. Orders you place show up here until they
					arrive.
				</p>
			</div>
		);
	}
	return (
		<Link
			className="bg-brand text-brand-foreground hover:bg-brand/85 focus-visible:ring-ring focus-visible:ring-offset-background flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-3 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
			href={ORDERS}
		>
			<TruckIcon aria-hidden className="size-5 shrink-0" />
			<p className="font-semibold">
				{countLabel(waiting.count, "order")} on the way
				{waiting.nextDeliverAt ? (
					<span className="font-normal">
						, next in{" "}
						<TimeLeft
							doneLabel="a moment"
							onDone={onArrive}
							serverNow={page.now}
							to={waiting.nextDeliverAt}
						/>
					</span>
				) : null}
			</p>
			<span className="ml-auto text-sm underline underline-offset-4">
				See my orders
			</span>
		</Link>
	);
}

function OfferGrid({
	offers,
	page,
	compact = false,
	onOrder,
	onExpire,
}: {
	offers: SupplyOffer[];
	page: SupplyPage;
	compact?: boolean;
	onOrder: (offer: SupplyOffer) => void;
	onExpire: () => void;
}) {
	return (
		<div
			className={
				compact
					? "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4"
					: "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
			}
		>
			{offers.map((offer, index) => (
				<OfferCard
					compact={compact}
					key={offer.id}
					offer={offer}
					onExpire={onExpire}
					onOrder={onOrder}
					priority={!compact && index < 3}
					serverNow={page.now}
				/>
			))}
		</div>
	);
}

function SectionTitle({
	id,
	title,
	lead,
}: {
	id: string;
	title: string;
	lead: string;
}) {
	return (
		<div className="space-y-1">
			<h2
				className="font-display text-2xl leading-none font-extrabold uppercase"
				id={id}
			>
				{title}
			</h2>
			<p className="text-muted-foreground max-w-prose text-sm">{lead}</p>
		</div>
	);
}

/** /supply: Titan's own store of limited goods that arrive by delivery. */
export function SupplyView({ initial }: { initial?: SupplyPage }) {
	const { data: page, error, refetch } = useSupplyPage(initial);
	// From the server's answer, so the first render matches on both sides.
	const signedIn = Boolean(page?.waiting);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const reload = () => {
		refetch();
	};
	const exclusives = page?.offers.filter(isExclusive) ?? [];
	const standing = page?.offers.filter((o) => !isExclusive(o)) ?? [];
	// Always the offer as the server last described it (price, stock, state).
	const selected = page?.offers.find((o) => o.id === selectedId) ?? null;
	const order = (offer: SupplyOffer) => setSelectedId(offer.id);
	return (
		<PageContainer className="space-y-10">
			<div className="space-y-4">
				<PageHeader
					actions={
						signedIn ? (
							<Button
								nativeButton={false}
								render={<Link href={ORDERS} />}
								variant="outline"
							>
								My orders
							</Button>
						) : null
					}
					className="pb-0"
					description="Limited goods sold by Titan itself. You pay when you order, and the crate arrives in your inventory at its delivery time."
					title="Supply Store"
				/>
				{page ? (
					<WaitingStrip onArrive={reload} page={page} signedIn={signedIn} />
				) : null}
			</div>

			{error && !page ? (
				<QueryError
					error={error}
					onRetry={reload}
					title="Couldn't load the Supply Store"
				/>
			) : null}
			{page || error ? null : (
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
					<Skeleton className="h-96 rounded-xl" />
					<Skeleton className="h-96 rounded-xl" />
					<Skeleton className="hidden h-96 rounded-xl lg:block" />
				</div>
			)}

			{page ? (
				<>
					<section aria-labelledby="supply-exclusives" className="space-y-4">
						<SectionTitle
							id="supply-exclusives"
							lead="Limited by stock or by time. Sold out and ended drops stay here for a day."
							title="Exclusives"
						/>
						{exclusives.length > 0 ? (
							<OfferGrid
								offers={exclusives}
								onExpire={reload}
								onOrder={order}
								page={page}
							/>
						) : (
							<p className="bg-card text-muted-foreground rounded-xl p-4 text-sm">
								No exclusive drops right now. The next one shows up here a week
								before it opens.
							</p>
						)}
					</section>

					<section aria-labelledby="supply-standing" className="space-y-6">
						<SectionTitle
							id="supply-standing"
							lead="No stock count and no end date."
							title="Always in stock"
						/>
						{standing.length > 0 ? (
							<Shelf
								description="Standing orders from the Titan depot."
								title="Supply goods"
							>
								<OfferGrid
									compact
									offers={standing}
									onExpire={reload}
									onOrder={order}
									page={page}
								/>
							</Shelf>
						) : null}
						<ExpPacksShelf />
						<GiftsShelf />
					</section>

					{signedIn ? (
						<section aria-labelledby="supply-orders" className="space-y-4">
							<SectionTitle
								id="supply-orders"
								lead="What you ordered here. A waiting order can be cancelled for a full refund until it arrives."
								title="My orders"
							/>
							<MyOrders
								empty={
									<p className="bg-card text-muted-foreground rounded-xl p-4 text-sm">
										You have not ordered anything yet. Pick a crate above and it
										is tracked here until it arrives.
									</p>
								}
								preview
							/>
						</section>
					) : null}
					<BuyDialog
						offer={selected}
						onClose={() => setSelectedId(null)}
						serverNow={page.now}
					/>
				</>
			) : null}
		</PageContainer>
	);
}
