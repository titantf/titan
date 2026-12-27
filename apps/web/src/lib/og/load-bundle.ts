/**
 * The share card of a shop bundle (#1850, #314): what is in it, what it costs
 * and what it saves. Null when the shop has no such bundle.
 */
import { plainText } from "@hype/contracts/colour-codes";
import { qualityColor } from "@hype/contracts/items";
import {
	bundleSlugSchema,
	type ShopBundle,
} from "@hype/contracts/shop-bundles";

import { bundleDeal } from "@/components/commerce/bundles/bundle-deal";
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { formatCredits } from "@/lib/format";

import type { DetailArt, DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { siteLookStill } from "./site-look-still";
import { clampText, countOf, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

const ALT_TEXT = 200;

/** The scene of the bundle's profile theme, else its items side by side. */
function bundleArt(items: ShopBundle["items"]): DetailArt {
	const scene = items
		.map((item) => siteLookStill(item.image))
		.find((look) => look?.fills);
	if (scene) {
		return { kind: "cover", src: scene.src };
	}
	return {
		items: items.map((item) => ({
			color: qualityColor(item.quality),
			src: brandCardStill(item.image, item.name) ?? item.image,
		})),
		kind: "items",
	};
}

/** The card of a bundle, as anybody sees it. */
function bundleCard(bundle: ShopBundle): DetailCardModel {
	const { description, items } = bundle;
	const { price, sale } = bundleDeal(bundle);
	const name = plainText(bundle.name);
	const names = items.map((item) => plainText(item.name)).join(", ");
	return {
		alt: clampText(
			`${name}, a bundle of ${countOf(items.length, "item")} in Titan's shop: ${names}`,
			ALT_TEXT
		),
		art: bundleArt(items),
		facts: [
			{ label: "Price", value: formatCredits(price) },
			{ label: "Saving", value: `${Math.round(sale * 100)}%` },
			{ label: "Items", value: formatCount(items.length) },
		],
		kind: "Shop bundle",
		text: description || names,
		title: name,
	};
}

export async function loadBundle(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	const known = bundleSlugSchema.safeParse(slug);
	if (!known.success) {
		return null;
	}
	const bundle = await cardRead<ShopBundle>(
		`/api/commerce/shop/bundles/${known.data}`,
		CARD_CACHE.catalogue
	);
	return bundle ? bundleCard(bundle) : null;
}
