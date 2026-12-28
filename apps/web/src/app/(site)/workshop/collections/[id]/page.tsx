import { plainText } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import type { CollectionDetail } from "@hype/contracts/workshop-social";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { CollectionDetailView } from "@/components/workshop/collection-detail";
import { apiGetForPage } from "@/lib/api";
import { describe, pageMetadata } from "@/lib/seo";
import {
	collectionDescription,
	collectionPageNode,
	isHiddenCollection,
} from "@/lib/seo-schema-workshop";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** The collection for metadata and page (one read); a bad, unknown or deleted id → 404. */
const load = cache(async (id: string) => {
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	return await apiGetForPage<CollectionDetail>(
		`/api/workshop/collections/${id}`,
		undefined,
		{ callbackURL: `/workshop/collections/${id}` }
	);
});

/** The owner's text as plain text, spoilers masked. */
const bodyText = ({ collection }: CollectionDetail) =>
	htmlToPlainText(collection.descriptionHtml);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const detail = await load((await params).id);
	const { collection } = detail;
	return pageMetadata({
		description: describe(collectionDescription(detail, bodyText(detail))),
		// opengraph-image.tsx draws it.
		image: null,
		noindex: isHiddenCollection(detail),
		path: `/workshop/collections/${collection.id}`,
		title: `${plainText(collection.title)} · Workshop collections`,
	});
}

export default async function CollectionPage({ params }: Props) {
	const detail = await load((await params).id);
	const { collection } = detail;
	const crumbs = breadcrumbList([
		{ name: "Workshop", path: "/workshop" },
		{ name: "Workshop collections", path: "/workshop/collections" },
		{
			name: plainText(collection.title),
			path: `/workshop/collections/${collection.id}`,
		},
	]);
	return (
		<PageContainer className="max-w-7xl">
			<JsonLd
				data={
					isHiddenCollection(detail)
						? crumbs
						: [collectionPageNode(detail, bodyText(detail)), crumbs]
				}
			/>
			<BackLink className="mb-4" href="/workshop/collections">
				Collections
			</BackLink>
			<CollectionDetailView initial={detail} />
		</PageContainer>
	);
}
