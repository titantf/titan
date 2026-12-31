"use client";

import type { ShopBundle, ShopBundles } from "@hype/contracts/shop-bundles";
import { bundlePath } from "@hype/contracts/shop-paths";
import type { Route } from "next";
import Link from "next/link";

import { ItemStrip } from "@/components/items/item-tile";
import { Shelf } from "@/components/site/shelf";

import { bundleDeal, dealPrice } from "../bundles/bundle-deal";
import { useBundles } from "../bundles/use-bundles";
import { OffBadge, TilePrice } from "./tile-parts";

function BundleTile({ bundle }: { bundle: ShopBundle }) {
	const deal = bundleDeal(bundle);
	return (
		<article className="shop-tile relative @2xl:w-auto w-72 shrink-0 snap-start overflow-hidden rounded-xl bg-card">
			<Link
				className="block h-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				href={bundlePath(bundle.slug) as Route}
			>
				<span className="flex min-h-24 items-center bg-tint p-3">
					<ItemStrip items={bundle.items} max={4} size={56} tooltip={false} />
				</span>
				<span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 p-3">
					<span className="wrap-anywhere min-w-0 font-medium text-sm">
						{bundle.name}
					</span>
					<TilePrice className="text-lg" item={dealPrice(deal)} />
				</span>
			</Link>
			<OffBadge sale={deal.sale} />
		</article>
	);
}

/**
 * The bundles staff made (#314). The sets of the profile themes have wide
 * pictures and a row of their own (./themes-shelf.tsx). Not drawn when none is
 * on sale, nor while it is not known.
 */
export function BundlesShelf({ initial }: { initial?: ShopBundles }) {
	const bundles = (useBundles(initial).data?.bundles ?? []).filter(
		({ theme }) => theme === null
	);
	return bundles.length === 0 ? null : (
		<Shelf
			columns="@2xl:grid-cols-2 @4xl:grid-cols-3"
			id="shop-bundles"
			title="Bundles"
		>
			{bundles.map((bundle) => (
				<BundleTile bundle={bundle} key={bundle.id} />
			))}
		</Shelf>
	);
}
