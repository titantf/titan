"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { catalogSourceLabel } from "@hype/contracts/item-catalog";
import type {
	CatalogBrief,
	CatalogDetail,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { BookOpenIcon, ShoppingBagIcon, StoreIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { QualityChip } from "@/components/items/history/history-parts";
import { ItemImg, itemFrame, QualityDot } from "@/components/items/item-image";
import { ItemPreview } from "@/components/items/preview/item-preview";
import {
	type PreviewItem,
	type PreviewLine,
	previewDescription,
	previewKindLine,
	previewLines,
} from "@/components/items/preview/preview-data";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { BackLink } from "@/components/site/back-link";
import { normalizeQuality } from "@/lib/items";

import { CatalogPrice, inShop } from "./catalog-price";
import { OwnedLine } from "./owned-line";
import { OwnersPanel } from "./owners-panel";
import { PANEL, PANEL_TITLE } from "./panel";

const previewOf = (item: CatalogRow): PreviewItem => ({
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

/** Where the shop sells the item: the gift shop or the shop's search for it. */
function shopHref(item: CatalogRow): string {
	if (item.sources.includes("giftShop") && !item.sources.includes("shop")) {
		return "/gifts";
	}
	return `/shop?${new URLSearchParams({ q: plainText(item.name) })}`;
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
							<span
								className="item-frame flex aspect-square items-center justify-center p-2"
								{...itemFrame(item.quality)}
							>
								<ItemImg
									alt={name}
									image={item.image}
									preview={{
										image: item.image,
										itemId: item.id,
										name,
										quality: item.quality,
										type: item.type,
									}}
									quality={item.quality}
									size={96}
								/>
							</span>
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
						line.tone === "positive" && "text-[#5b8fd6]",
						line.tone === "negative" && "text-destructive",
						line.tone === "neutral" && "text-muted-foreground"
					)}
					key={line.text}
				>
					{line.swatch ? (
						<span
							aria-hidden
							className="size-3 shrink-0 rounded-sm ring-1 ring-border"
							style={{ backgroundColor: line.swatch }}
						/>
					) : null}
					{line.text}
				</li>
			))}
		</ul>
	);
}

/** Buy it in the Shop, see its market listings, open the Collection book. */
function ItemLinks({ item }: { item: CatalogRow }) {
	const shop = inShop(item);
	return (
		<div className="flex flex-wrap gap-2 pt-1">
			{shop ? (
				<Link
					className={buttonVariants({ size: "sm" })}
					href={shopHref(item) as Route}
				>
					<ShoppingBagIcon />
					{item.sources.includes("shop") ? "Buy in the Shop" : "Gift shop"}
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
			<Link
				className={buttonVariants({ size: "sm", variant: "outline" })}
				href="/collection"
			>
				<BookOpenIcon />
				Collection book
			</Link>
			<ShareToFeedButton
				name={item.name}
				target={{ place: "catalog", ref: item.id }}
			/>
		</div>
	);
}

/** Every way to get the item, or why there is none. */
function WaysPanel({
	item,
	ways,
}: {
	item: CatalogRow;
	ways: CatalogDetail["ways"];
}) {
	return (
		<section aria-labelledby="item-ways" className={PANEL}>
			<h2 className={PANEL_TITLE} id="item-ways">
				How to get it
			</h2>
			{ways.length > 0 ? (
				<ul className="mt-3 divide-y divide-border">
					{ways.map((way) => (
						<li
							className="flex items-baseline justify-between gap-3 py-2 text-sm"
							key={`${way.source}-${way.label}-${way.detail}`}
						>
							<span className="min-w-0">
								<span className="font-medium">{way.label}</span>
								{way.detail ? (
									<span className="text-muted-foreground"> {way.detail}</span>
								) : null}
							</span>
							<span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px]">
								{catalogSourceLabel(way.source)}
							</span>
						</li>
					))}
				</ul>
			) : (
				<p className="mt-3 text-muted-foreground text-sm">
					{item.retired
						? "Retired: no shop, drop or reward gives it any more."
						: "No shop, drop or reward table gives this item right now."}
				</p>
			)}
		</section>
	);
}

/** Shop price, market value, copies in play and what the item allows. */
function FactsPanel({
	circulation,
	item,
	sold,
}: Pick<CatalogDetail, "circulation" | "sold"> & { item: CatalogRow }) {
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
				{sold > 0 ? (
					<Fact label="Bought from the shop">
						<Num value={sold} />
					</Fact>
				) : null}
				<Fact label="Tradable">{yesNo(item.tradable)}</Fact>
				<Fact label="Giftable">{yesNo(item.giftable)}</Fact>
				<Fact label="Sold on the market">{yesNo(item.marketable)}</Fact>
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
	const { item, circulation, ways, variants, setItems, sold } = detail;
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
				<div
					className="item-frame relative flex aspect-square w-full max-w-[320px] items-center justify-center justify-self-center p-8 md:justify-self-start"
					{...itemFrame(item.quality)}
				>
					<ItemImg
						alt={name}
						effect={{ fn: item.effect, type: item.type }}
						image={item.image}
						preview={false}
						priority
						quality={item.quality}
						size={320}
					/>
				</div>
				<div className="min-w-0 space-y-4">
					<div className="space-y-2">
						<div className="flex flex-wrap items-center gap-2">
							<QualityChip quality={quality} />
							{item.set ? <Badge variant="outline">{item.set}</Badge> : null}
							{item.season ? (
								<Badge variant="outline">{item.season}</Badge>
							) : null}
							{item.retired ? <Badge variant="secondary">Retired</Badge> : null}
						</div>
						<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,7vw,2.5rem)] uppercase leading-[0.95]">
							{name}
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
							Copies players already own keep working.
						</p>
					) : null}
					<ItemPreview item={preview} />
					<ItemLinks item={item} />
				</div>
			</div>

			<div className="grid gap-4 md:grid-cols-2">
				<WaysPanel item={item} ways={ways} />

				<FactsPanel circulation={circulation} item={item} sold={sold} />
			</div>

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
		</article>
	);
}
