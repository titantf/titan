"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { CATALOG_STATUS_LABEL } from "@hype/contracts/item-catalog";
import type {
	CatalogBrief,
	CatalogDetail,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";
import type { ItemSales } from "@hype/contracts/item-sales";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { BookOpenIcon, ShoppingBagIcon, StoreIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";

import { SaleRuleBadges } from "@/components/commerce/sale-rules";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { docsUrl } from "@/components/core/docs-link";
import { Num } from "@/components/core/num";
import { QualityDot } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ItemPreview } from "@/components/items/preview/item-preview";
import {
	type PreviewItem,
	type PreviewLine,
	previewDescription,
	previewKindLine,
	previewLines,
} from "@/components/items/preview/preview-data";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { QualityChip } from "@/components/items/quality-chip";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { HowToGetList } from "@/components/items/ways/how-to-get-list";
import { BackLink } from "@/components/site/back-link";
import { HeartText } from "@/components/social/heart-text";
import { PageThread } from "@/components/social/page-thread";
import { WishButton } from "@/components/wishlist/wish-button";
import { formatDayUtc } from "@/lib/format";
import { normalizeQuality } from "@/lib/items";

import { CatalogPrice, inShop } from "./catalog-price";
import { OwnedLine } from "./owned-line";
import { OwnersPanel } from "./owners-panel";
import { PANEL, PANEL_TITLE } from "./panel";
import { SalesPanel } from "./sales-panel";

// Only a chest's page loads the list of what is inside.
const ChestContentsPanel = dynamic(() =>
	import("@/components/inventory/chest-contents").then(
		(m) => m.ChestContentsPanel
	)
);

// Only an egg's page loads the odds of its pets.
const EggOdds = dynamic(() =>
	import("@/components/pets/egg-odds").then((m) => m.EggOdds)
);

const previewOf = (item: CatalogRow): PreviewItem => ({
	colouredName: item.colouredName,
	description: item.description,
	function: item.effect,
	image: item.image,
	itemId: item.id,
	levelRange: item.levelRange,
	name: plainText(item.name),
	quality: item.quality,
	type: item.type,
	typeExplanation: item.typeExplanation,
});

/** Where the shop sells the item, opened there (#1619). */
function shopHref(item: CatalogRow): string {
	if (item.soldIn === "giftShop") {
		return `/gifts?item=${item.id}`;
	}
	return `/shop?item=${item.id}`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex items-baseline justify-between gap-3 py-2 text-sm">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="text-right font-medium tabular-nums">{children}</dd>
		</div>
	);
}

const yesNo = (value: boolean) => (value ? "Yes" : "No");

/** An answer from before the sales were counted has none. */
const NO_SALES: ItemSales = { market: null, shop: null };

/** Variants or set members: small tiles linking to their own pages. */
function BriefGrid({ items }: { items: readonly CatalogBrief[] }) {
	return (
		<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
			{items.map((item) => {
				const name = plainText(item.name);
				return (
					<li key={item.id}>
						<Link
							className="flex flex-col gap-1.5 rounded-lg p-1.5 transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							href={`/items/${item.slug}` as Route}
						>
							<ItemTile beside="name" item={item} size="fill" tooltip={false} />
							<span className="flex items-start gap-1.5 text-xs leading-snug">
								<QualityDot className="mt-1" quality={item.quality} />
								<span className="line-clamp-2">{name}</span>
							</span>
						</Link>
					</li>
				);
			})}
		</ul>
	);
}

/** The item's attributes in TF2's colours (blue does, red harms, grey tells). */
function AttributeLines({ lines }: { lines: readonly PreviewLine[] }) {
	if (lines.length === 0) {
		return null;
	}
	return (
		<ul className="space-y-1 text-sm">
			{lines.map((line) => (
				<li
					className={cn(
						"flex items-center gap-2",
						line.tone === "positive" && "text-[#3568ad] dark:text-[#5b8fd6]",
						line.tone === "negative" && "text-destructive",
						line.tone === "neutral" && "text-muted-foreground"
					)}
					key={line.text}
				>
					{line.swatch ? (
						<span
							aria-hidden
							className="size-3 shrink-0 rounded-sm ring-1 ring-border"
							style={{ background: line.swatch }}
						/>
					) : null}
					{line.text}
				</li>
			))}
		</ul>
	);
}

/** Buy it in the Shop, see its market listings, open the Collection book. */
function ItemLinks({ inBook, item }: { inBook: boolean; item: CatalogRow }) {
	const shop = inShop(item);
	return (
		<div className="flex flex-wrap gap-2 pt-1">
			{shop ? (
				<Link
					className={buttonVariants({ size: "sm" })}
					href={shopHref(item) as Route}
				>
					<ShoppingBagIcon />
					{item.soldIn === "shop" ? "Buy in the Shop" : "Gift shop"}
				</Link>
			) : null}
			{item.marketable ? (
				<Link
					className={buttonVariants({ size: "sm", variant: "secondary" })}
					href={`/market/${item.id}` as Route}
				>
					<StoreIcon />
					{item.market.listed > 0
						? `Market (${item.market.listed} listed)`
						: "Market"}
				</Link>
			) : null}
			{inBook ? (
				<Link
					className={buttonVariants({ size: "sm", variant: "outline" })}
					href={`/collection?item=${item.id}` as Route}
				>
					<BookOpenIcon />
					Collection book
				</Link>
			) : null}
			<WishButton itemId={item.id} withLabel />
			<ShareToFeedButton
				name={item.name}
				target={{ place: "catalog", ref: item.id }}
			/>
		</div>
	);
}

/** Shop price, market value, copies in play and what the item allows. */
function FactsPanel({
	circulation,
	item,
	sales,
}: Pick<CatalogDetail, "circulation" | "sales"> & { item: CatalogRow }) {
	const shop = inShop(item);
	return (
		<section aria-labelledby="item-facts" className={PANEL}>
			<h2 className={PANEL_TITLE} id="item-facts">
				Value and numbers
			</h2>
			<dl className="mt-3 divide-y divide-border">
				{shop ? (
					<Fact label="Shop price">
						<CatalogPrice className="justify-end" item={item} />
					</Fact>
				) : null}
				{item.marketable ? (
					<Fact label="Lowest on the market">
						{item.market.lowest === null ? (
							"None listed"
						) : (
							<CurrencyAmount amount={item.market.lowest} currency="credits" />
						)}
					</Fact>
				) : null}
				<Fact label="In circulation">
					<Num value={circulation.copies} />
				</Fact>
				<Fact label="Players who own it">
					<Num value={circulation.owners} />
				</Fact>
				{sales.shop && sales.shop.week > 0 ? (
					<Fact label="Sold this week">
						<Num value={sales.shop.week} />
					</Fact>
				) : null}
				{sales.shop ? (
					<Fact label={`Sold since ${formatDayUtc(sales.shop.since)}`}>
						<Num value={sales.shop.total} />
					</Fact>
				) : null}
				{sales.market ? (
					<>
						<Fact label="Sold between players">
							<Num value={sales.market.sold} />
						</Fact>
						<Fact
							label={`Last market price, ${formatDayUtc(sales.market.lastSoldAt)}`}
						>
							<CurrencyAmount
								amount={sales.market.lastPrice}
								currency="credits"
							/>
						</Fact>
					</>
				) : null}
				<Fact label="Tradable">{yesNo(item.tradable)}</Fact>
				<Fact label="Giftable">{yesNo(item.giftable)}</Fact>
				<Fact label="Can be sold on the market">{yesNo(item.marketable)}</Fact>
			</dl>
		</section>
	);
}

/**
 * One item's catalog page: large art, name and kind, what it does, how to get
 * it, its price and market value, how many exist and who owns them, its set
 * and variants, and links to the Shop, the Market and the Collection book. A
 * signed-in player who owns it is told so.
 */
export function CatalogItemView({ detail }: { detail: CatalogDetail }) {
	const { item, circulation, ways, variants, setItems } = detail;
	const { sales = NO_SALES } = detail;
	const name = plainText(item.name);
	// The catalog row has no colour, sound or sprite of its own.
	const { item: preview } = useItemPreview(previewOf(item));
	const kind = previewKindLine(preview) ?? itemTypeName(item.type);
	const description = previewDescription(preview);
	const lines = previewLines(preview);
	const quality = normalizeQuality(item.quality) ?? item.quality;
	return (
		<article className="space-y-6">
			<BackLink href="/items">Item catalog</BackLink>
			<div className="grid gap-6 md:grid-cols-[minmax(0,320px)_1fr] md:gap-8">
				{/* Small where the page opens in a bottom drawer: its name shows too. */}
				<ItemTile
					className="max-w-40 md:max-w-[320px]"
					item={preview}
					preview={false}
					priority
					size="fill"
					sizes="(min-width: 768px) 320px, 160px"
					tooltip={false}
					turning
				/>
				<div className="min-w-0 space-y-4">
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-2">
							<QualityChip quality={quality} />
							{item.set ? <Badge variant="outline">{item.set}</Badge> : null}
							{item.season ? (
								<Badge variant="outline">{item.season}</Badge>
							) : null}
							{item.status === "gone" ? (
								<Badge variant="secondary">{CATALOG_STATUS_LABEL.gone}</Badge>
							) : null}
							{inShop(item) ? <SaleRuleBadges rules={item.saleRules} /> : null}
						</div>
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,7vw,2.5rem)] uppercase leading-[0.95]">
							<HeartText>{name}</HeartText>
						</h1>
						<p className="text-muted-foreground">{kind}</p>
					</div>
					<OwnedLine item={item} />
					<AttributeLines lines={lines} />
					{description ? (
						<p className="whitespace-pre-line text-[15px]">{description}</p>
					) : null}
					{item.retired ? (
						<p className="text-muted-foreground text-sm">
							Staff retired this item: it is out of the shop and the drops.
							Players keep the copies they own.
						</p>
					) : null}
					<ItemPreview item={preview} />
					<ItemLinks inBook={detail.inBook} item={item} />
				</div>
			</div>

			<div className="grid gap-4 md:grid-cols-2">
				<section aria-labelledby="item-ways" className={PANEL}>
					<h2 className={PANEL_TITLE} id="item-ways">
						How to get it
					</h2>
					<HowToGetList name={name} status={item.status} ways={ways} />
					<Link
						className="relative mt-3 inline-block text-muted-foreground text-xs underline underline-offset-2 after:absolute after:-inset-3 hover:text-foreground"
						href={docsUrl("economy/where-to-get-it") as Route}
					>
						Drop rates of every kind of item
					</Link>
				</section>

				<FactsPanel circulation={circulation} item={item} sales={sales} />
			</div>

			{detail.chest ? (
				<section aria-labelledby="item-inside" className={PANEL}>
					<h2 className={PANEL_TITLE} id="item-inside">
						What's inside
					</h2>
					<div className="mt-3">
						<ChestContentsPanel itemId={item.id} titled={false} />
					</div>
				</section>
			) : null}

			{item.type === PET_EGG_ITEM_TYPE ? (
				<section aria-labelledby="item-hatch" className={PANEL}>
					<h2 className={PANEL_TITLE} id="item-hatch">
						What can hatch
					</h2>
					<div className="mt-3">
						<EggOdds fn={item.effect} />
					</div>
				</section>
			) : null}

			{sales.shop ? <SalesPanel shop={sales.shop} /> : null}

			<OwnersPanel circulation={circulation} itemId={item.id} key={item.id} />

			{setItems.length > 0 ? (
				<section aria-labelledby="item-set" className={PANEL}>
					<h2 className={PANEL_TITLE} id="item-set">
						{item.set ? `More from ${item.set}` : "Same set"}
					</h2>
					<div className="mt-3">
						<BriefGrid items={setItems} />
					</div>
				</section>
			) : null}

			{variants.length > 0 ? (
				<section aria-labelledby="item-variants" className={PANEL}>
					<h2 className={PANEL_TITLE} id="item-variants">
						Other rarities
					</h2>
					<div className="mt-3">
						<BriefGrid items={variants} />
					</div>
				</section>
			) : null}

			<PageThread id={item.id} key={`comments-${item.id}`} type="item" />
		</article>
	);
}
