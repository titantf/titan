import { plainText } from "@hype/contracts/colour-codes";
import { catalogSlugRef } from "@hype/contracts/item-catalog";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { qualifiedName } from "@hype/contracts/items";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { petSpeciesBySlug } from "@hype/contracts/pets/dex";
import { petPagePath, petSlug } from "@hype/contracts/pets/picture";
import type { Metadata, Route } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { CatalogItemView } from "@/components/item-catalog/item-detail";
import { loadCatalogDetail } from "@/components/item-catalog/load-catalog";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { describe, pageMetadata } from "@/lib/seo";
import { productNode } from "@/lib/seo-schema";

/** What the catalog stores for an item nobody wrote about. */
const NO_DESCRIPTION = /^no description\.?$/i;

interface Props {
	params: Promise<{ slug: string }>;
}

/**
 * The item a slug names (by the id or legacy number it starts with), or a 404.
 * A pet of any rarity leads to the page of its species (#3608).
 */
async function detailOf(params: Props["params"]) {
	const { slug } = await params;
	const ref = catalogSlugRef(slug);
	const detail = ref ? await loadCatalogDetail(ref) : null;
	if (!detail) {
		notFound();
	}
	const { name, type } = detail.item;
	const species =
		type === PET_ITEM_TYPE ? petSpeciesBySlug(petSlug(plainText(name))) : null;
	if (species) {
		permanentRedirect(petPagePath(species) as Route);
	}
	return { detail, slug };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { detail } = await detailOf(params);
	const { item, circulation } = detail;
	const name = qualifiedName(item.quality, plainText(item.name));
	const type = itemTypeName(item.type);
	const about = plainText(item.description);
	const facts = [
		`${name}${type ? ` (${type})` : ""} in the titan.tf item catalog.`,
		detail.ways.length > 0
			? `Get it from: ${detail.ways
					.slice(0, 3)
					.map((w) => w.label)
					.join(", ")}.`
			: null,
		`${circulation.copies.toLocaleString("en-US")} in circulation.`,
		NO_DESCRIPTION.test(about) ? null : about,
	];
	return pageMetadata({
		description: describe(facts.filter(Boolean).join(" ")),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		path: `/items/${item.slug}`,
		title: `${plainText(item.name)} · Item Catalog`,
	});
}

/** One item definition's catalog page: `/items/3201-the-scout`. */
export default async function CatalogItemPage({ params }: Props) {
	const { detail, slug } = await detailOf(params);
	const { item } = detail;
	if (slug !== item.slug) {
		// `/items/3201`, an old name or the definition id: one address per item.
		permanentRedirect(`/items/${item.slug}`);
	}
	const path = `/items/${item.slug}`;
	const name = qualifiedName(item.quality, plainText(item.name));
	return (
		<PageContainer>
			<JsonLd
				data={[
					// Priced in site credits or gems only: no Offer (not a real currency).
					productNode({
						category: item.type,
						description: plainText(item.description) || null,
						image: item.image,
						name,
						path,
						sku: item.legacyId === null ? item.id : String(item.legacyId),
					}),
					breadcrumbList([
						{ name: "Item Catalog", path: "/items" },
						{ name, path },
					]),
				]}
			/>
			<CatalogItemView detail={detail} />
		</PageContainer>
	);
}
