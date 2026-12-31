"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { themePieceId } from "@hype/contracts/flair-catalog";
import type { ShopBundle, ShopBundles } from "@hype/contracts/shop-bundles";
import { bundlePath } from "@hype/contracts/shop-paths";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { Route } from "next";
import Link from "next/link";

import { BannerArt } from "@/components/flair/art";
import { ThemeBannerMotion } from "@/components/flair/theme-scene";
import { Shelf } from "@/components/site/shelf";

import { bundleDeal, dealPrice } from "../bundles/bundle-deal";
import { useBundles } from "../bundles/use-bundles";
import { SITE_SHELF_HREF, THEME_KIND } from "../shop-filters";
import { THEMES_SHOWN } from "./front-bundles";
import { OffBadge, TilePrice } from "./tile-parts";

const WIDTH = "@2xl:w-auto w-72 shrink-0 snap-start";
const SAMPLES = ["a", "b", "c"];

/** A theme's set: its own banner, moving, as wide as it is on a profile. */
function ThemeTile({ bundle, theme }: { bundle: ShopBundle; theme: string }) {
	const deal = bundleDeal(bundle);
	return (
		<article
			className={`shop-tile relative overflow-hidden rounded-xl bg-card ${WIDTH}`}
		>
			<Link
				className="block outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				href={bundlePath(bundle.slug) as Route}
			>
				<span className="relative block aspect-[8/3] overflow-hidden bg-tint">
					<BannerArt id={themePieceId(theme, "banner") ?? theme} />
					<ThemeBannerMotion theme={theme} />
				</span>
				<span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 p-3">
					<span className="wrap-anywhere min-w-0 font-medium text-sm">
						{plainText(bundle.name)}
					</span>
					<TilePrice className="text-lg" item={dealPrice(deal)} />
				</span>
			</Link>
			<OffBadge sale={deal.sale} />
		</article>
	);
}

/**
 * The profile themes (#1781), each sold as a bundle with its matching pieces
 * (#1850): whole looks need a wide picture, so they have a row of their own on
 * the front page. Not drawn when none is on sale.
 */
export function ThemesShelf({ initial }: { initial?: ShopBundles }) {
	const { data, isPending } = useBundles(initial);
	const themes = (data?.bundles ?? [])
		.flatMap((bundle) =>
			bundle.theme ? [{ bundle, theme: bundle.theme }] : []
		)
		.slice(0, THEMES_SHOWN);
	if (!isPending && themes.length === 0) {
		return null;
	}
	return (
		<Shelf
			columns="@2xl:grid-cols-2 @4xl:grid-cols-3"
			id="shop-themes"
			link={{ href: `${SITE_SHELF_HREF}&kind=${THEME_KIND}` as Route }}
			title="Profile themes"
		>
			{isPending
				? SAMPLES.map((id) => (
						<Skeleton className={`h-46 rounded-xl ${WIDTH}`} key={id} />
					))
				: themes.map(({ bundle, theme }) => (
						<ThemeTile bundle={bundle} key={bundle.id} theme={theme} />
					))}
		</Shelf>
	);
}
