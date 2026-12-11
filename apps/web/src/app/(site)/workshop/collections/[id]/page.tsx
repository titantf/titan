import type { CollectionDetail } from "@hype/contracts/workshop-social";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { CollectionDetailView } from "@/components/workshop/collection-detail";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ id: string }>;
}

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		return { title: "Workshop collection" };
	}
	// Same request as the page: apiGet dedupes it per render.
	const detail = await apiGetOrNull<CollectionDetail>(
		`/api/workshop/collections/${id}`
	);
	if (!detail) {
		return { title: "Workshop collection" };
	}
	const { collection } = detail;
	return {
		description: collection.description.slice(0, 250),
		// An unlisted collection is reachable by link only: keep it out of search engines too.
		robots: collection.visibility === "unlisted" ? { index: false } : undefined,
		title: `${collection.title} - Workshop collection`,
	};
}

export default async function CollectionPage({ params }: Props) {
	const { id } = await params;
	if (!OBJECT_ID.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<CollectionDetail>(
		`/api/workshop/collections/${id}`,
		undefined,
		{ callbackURL: `/workshop/collections/${id}` }
	);
	return (
		<PageContainer className="max-w-7xl">
			<BackLink className="mb-4" href="/workshop/collections">
				Collections
			</BackLink>
			<CollectionDetailView initial={detail} />
		</PageContainer>
	);
}
