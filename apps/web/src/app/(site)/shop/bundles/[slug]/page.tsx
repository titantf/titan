import { bundlePath, type ShopBundle } from "@hype/contracts/shop-bundles";
import type { Metadata } from "next";

import { BundleView } from "@/components/commerce/bundles/bundle-view";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetPublicForPage } from "@/lib/api";
import { describe, pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ slug: string }>;
}

async function bundleOf(params: Props["params"]): Promise<ShopBundle> {
	const { slug } = await params;
	return await apiGetPublicForPage<ShopBundle>(
		`/api/commerce/shop/bundles/${encodeURIComponent(slug)}`
	);
}

const leadOf = ({ description, items }: ShopBundle): string =>
	description || `${items.length} items for less than one by one.`;

/** A bundle whose own name ends in "Bundle" does not say it twice. */
const titleOf = ({ name }: ShopBundle): string =>
	name.toLowerCase().endsWith("bundle") ? name : `${name} bundle`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const bundle = await bundleOf(params);
	return pageMetadata({
		description: describe(`${bundle.name}, a shop bundle. ${leadOf(bundle)}`),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		path: bundlePath(bundle.slug),
		title: titleOf(bundle),
	});
}

/** Several shop items sold together for less (#314, #1850). */
export default async function BundlePage({ params }: Props) {
	const bundle = await bundleOf(params);
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Shop", path: "/shop" },
					{ name: bundle.name, path: bundlePath(bundle.slug) },
				])}
			/>
			<PageHeader description={leadOf(bundle)} title={bundle.name} />
			<BundleView initial={bundle} key={bundle.slug} />
		</PageContainer>
	);
}
