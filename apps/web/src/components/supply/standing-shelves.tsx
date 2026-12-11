"use client";

import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";

import { ExpPackGrid } from "@/components/commerce/exp-pack-grid";
import { ItemCard } from "@/components/commerce/item-card";
import type { GiftShop } from "@/components/commerce/types";
import { CreditsIcon } from "@/components/core/currency-icon";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";

/** A titled shelf of the "Always in stock" part of the page. */
export function Shelf({
	title,
	description,
	action,
	children,
}: {
	title: string;
	description: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
				<div>
					<h3 className="font-semibold">{title}</h3>
					<p className="text-muted-foreground text-sm">{description}</p>
				</div>
				{action}
			</div>
			{children}
		</div>
	);
}

/** EXP packs: the gift shop's grid and its buy route, as they are. */
export function ExpPacksShelf() {
	return (
		<Shelf
			description="Paid in gems and added to your inventory at once. Use one for XP."
			title="EXP packs"
		>
			<ExpPackGrid />
		</Shelf>
	);
}

/** A row of the gift shop's goods. Sending happens in the gift shop. */
export function GiftsShelf() {
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<GiftShop>("/api/commerce/gifts"),
		queryKey: ["commerce", "gifts"],
	});
	const goods = data
		? [
				...data.plus.map((item) => ({
					credits: false,
					item,
					price: `${formatNumber(item.price)} gems`,
				})),
				...data.giftcards.map((item) => ({
					credits: true,
					item,
					price: formatCredits(item.price),
				})),
			].slice(0, 6)
		: [];
	let body: ReactNode = <Skeleton className="h-40 w-full rounded-xl" />;
	if (error && !data) {
		body = (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the gifts"
			/>
		);
	} else if (data && goods.length === 0) {
		body = (
			<p className="bg-card text-muted-foreground rounded-xl p-4 text-sm">
				The gift shop has nothing on its shelves right now.
			</p>
		);
	} else if (data) {
		body = (
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
				{goods.map(({ credits, item, price }) => (
					<ItemCard
						footer={
							<Button
								className="w-full"
								nativeButton={false}
								render={<Link href="/gifts" />}
								size="sm"
								variant="secondary"
							>
								{credits ? <CreditsIcon className="size-3.5" /> : null}
								{price}
								{credits ? <span className="sr-only"> credits</span> : null}
							</Button>
						}
						item={item}
						key={item.id}
					/>
				))}
			</div>
		);
	}
	return (
		<Shelf
			action={
				<Button
					nativeButton={false}
					render={<Link href="/gifts" />}
					size="sm"
					variant="outline"
				>
					Open the gift shop
				</Button>
			}
			description="Titan+ passes and gift cards for another player. You pick who gets it in the gift shop."
			title="Gifts"
		>
			{body}
		</Shelf>
	);
}
