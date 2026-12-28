"use client";

// A bundle's page (#1850, #314): what is in it, what it saves, and buying it.
// The set of a profile theme shows on the viewer's own card.
import { shownName } from "@hype/contracts/colour-codes";
import { themeSetIds, wearFlairSet } from "@hype/contracts/flair-catalog";
import type { ShopBundle } from "@hype/contracts/shop-bundles";
import { bundlePath } from "@hype/contracts/shop-paths";
import { Button } from "@hype/ui/components/button";
import { CheckIcon, ShoppingCartIcon } from "lucide-react";
import Link from "next/link";

import { Credits } from "@/components/core/num";
import { FlairPreview } from "@/components/flair/flair-preview";
import { TryThemeButton } from "@/components/flair/try-theme-button";
import { useMyFlair } from "@/components/flair/use-my-flair";
import { WearSetButton } from "@/components/flair/wear-button";
import { ItemActButton } from "@/components/inventory/item-act-button";
import { ItemName } from "@/components/items/item-name";
import { ItemTile } from "@/components/items/item-tile";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { useMe } from "@/hooks/use-me";
import { countLabel } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import { TilePrice } from "../front/tile-parts";
import { QualityTag } from "../item-visuals";
import { SaleRuleBadges } from "../sale-rules";
import { GetCurrencyButton, MissingNote } from "../swap/get-currency-button";
import { useItemDialog } from "../use-item-dialog";
import { SALE_BLOCK_TEXT } from "../use-sale-block";
import {
	type BundleDeal,
	bundleBlock,
	bundleDeal,
	dealPrice,
	hasWholeBundle,
} from "./bundle-deal";
import { useBundle, useBuyBundle, useMyBundle } from "./use-bundles";

/** The whole set on the viewer's card; a sample card when signed out. */
function SetPreview({ theme }: { theme: string }) {
	const { data: me } = useMe();
	const { mine } = useMyFlair(Boolean(me));
	return (
		<FlairPreview
			loadout={wearFlairSet(mine.data?.equipped ?? {}, themeSetIds(theme))}
			self={{
				avatar: me?.profile?.avatar ?? "",
				name: me?.profile?.name ?? "Your name",
				nameColor: me?.profile?.nameColor,
				steamId: me?.user.steamId ?? "0",
			}}
		/>
	);
}

/** The pictures of a bundle that is not a look. */
function ItemsPreview({ bundle }: { bundle: ShopBundle }) {
	return (
		<div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-card p-6">
			{bundle.items.map((item) => (
				<ItemTile
					count={item.quantity}
					item={item}
					key={item.id}
					size={bundle.items.length > 6 ? 80 : 112}
				/>
			))}
		</div>
	);
}

/**
 * One item of the bundle: opens its own window, where it sells alone. Beside
 * one the player has: open, use or equip it (#2030).
 */
function BundleItem({
	item,
	onOpen,
	owned,
	wornAsSet,
}: {
	item: ShopBundle["items"][number];
	onOpen: (itemId: string) => void;
	owned: boolean;
	/** A theme's pieces go on together, with the button at the price. */
	wornAsSet: boolean;
}) {
	return (
		<li className="flex items-center gap-1.5">
			<button
				className="relative flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-lg bg-tint p-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => onOpen(item.id)}
				type="button"
			>
				{/* Named by its own words; the tile would say them again. */}
				<span aria-hidden="true" className="contents">
					<ItemTile
						className="bg-background"
						count={item.quantity}
						item={item}
						size={56}
						tooltip={false}
					/>
				</span>
				<span className="sr-only">Open </span>
				<span className="min-w-0 flex-1 space-y-0.5">
					<ItemName
						className="block font-medium text-sm"
						lines={2}
						name={shownName(item)}
					/>
					{item.quantity > 1 ? (
						<span className="sr-only">, {item.quantity} of them</span>
					) : null}
					<QualityTag quality={item.quality} />
					<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={item} />
					<SaleRuleBadges rules={item.saleRules} small />
				</span>
				{owned ? (
					<span className="flex shrink-0 items-center gap-1 text-sm text-success">
						<CheckIcon aria-hidden className="size-4" />
						You have it
					</span>
				) : (
					<Credits
						cents={item.salePrice * item.quantity}
						className="shrink-0 font-semibold text-sm"
					/>
				)}
			</button>
			{owned && !wornAsSet ? (
				<ItemActButton itemId={item.id} name={shownName(item)} />
			) : null}
		</li>
	);
}

/** What the rest costs, against one by one. */
function DealLines({ deal }: { deal: BundleDeal }) {
	return (
		<div className="space-y-1">
			<TilePrice className="text-3xl" item={dealPrice(deal)} />
			{deal.saving > 0 ? (
				<p className="font-medium text-sm text-success">
					You save <Credits cents={deal.saving} /> (
					{Math.round(deal.sale * 100)}%)
				</p>
			) : null}
			{deal.owned.size > 0 ? (
				<p className="text-muted-foreground text-sm">
					{countLabel(deal.owned.size, "item")} you have{" "}
					{deal.owned.size === 1 ? "is" : "are"} off the price.
				</p>
			) : null}
		</div>
	);
}

function BuyButton({
	bundle,
	deal,
	ready,
}: {
	bundle: ShopBundle;
	deal: BundleDeal;
	/** The player's own price is known. */
	ready: boolean;
}) {
	const { data: me, isPending } = useMe();
	const buy = useBuyBundle(bundle);
	if (!(me || isPending)) {
		return (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(bundlePath(bundle.slug))} />}
				size="lg"
			>
				Sign in to buy
			</Button>
		);
	}
	const block = ready
		? bundleBlock(bundle, deal, me?.profile?.plusUntil)
		: null;
	if (block === "plus") {
		return (
			<Button nativeButton={false} render={<Link href="/plus" />} size="lg">
				Get Titan+ to buy
			</Button>
		);
	}
	if (block) {
		return (
			<Button disabled size="lg" variant="outline">
				{SALE_BLOCK_TEXT[block]}
			</Button>
		);
	}
	const { price } = deal;
	const missing = price - (me?.balances.credits ?? 0);
	if (me && ready && missing > 0) {
		return (
			<>
				<MissingNote amount={missing} currency="credits" />
				<GetCurrencyButton
					amount={missing}
					back={bundlePath(bundle.slug)}
					currency="credits"
					size="lg"
				/>
			</>
		);
	}
	return (
		<Button
			busy={buy.isPending}
			disabled={!(ready && me)}
			onClick={() => buy.mutate(price)}
			size="lg"
		>
			<ShoppingCartIcon />
			Buy the bundle
		</Button>
	);
}

export function BundleView({ initial }: { initial: ShopBundle }) {
	const { data: bundle } = useBundle(initial);
	const mine = useMyBundle(bundle.slug);
	const itemWindow = useItemDialog();
	const deal = bundleDeal(bundle, mine.data);
	const complete = hasWholeBundle(bundle, deal);
	const { theme } = bundle;
	return (
		<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
			{theme ? <SetPreview theme={theme} /> : <ItemsPreview bundle={bundle} />}
			<section
				aria-label="Price"
				className="space-y-4 rounded-2xl bg-card p-4 md:p-5"
			>
				{complete ? (
					<p className="flex items-center gap-2 font-semibold">
						<CheckIcon aria-hidden className="size-5 text-success" />
						You have everything in this bundle
					</p>
				) : (
					<DealLines deal={deal} />
				)}
				<div className="flex flex-col gap-2">
					{complete ? null : (
						<BuyButton bundle={bundle} deal={deal} ready={!mine.isPending} />
					)}
					{complete && theme ? (
						<WearSetButton ids={themeSetIds(theme)} size="lg" />
					) : null}
					{theme ? <TryThemeButton size="lg" theme={theme} /> : null}
				</div>
			</section>
			<section
				aria-labelledby="bundle-items"
				className="space-y-3 lg:col-span-2"
			>
				<div>
					<h2 className="font-semibold text-lg" id="bundle-items">
						In this bundle
					</h2>
					<p className="text-muted-foreground text-sm">
						{theme
							? "Each piece is also sold alone, and goes with the pieces of any other theme."
							: "Each item is also sold alone."}
					</p>
				</div>
				<ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
					{bundle.items.map((item) => (
						<BundleItem
							item={item}
							key={item.id}
							onOpen={itemWindow.open}
							owned={deal.owned.has(item.id)}
							wornAsSet={theme !== null}
						/>
					))}
				</ul>
			</section>
			{itemWindow.layer}
		</div>
	);
}
