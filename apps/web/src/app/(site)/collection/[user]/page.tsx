import type { Metadata } from "next";

import { CollectionBook } from "@/components/inventory/collection-book";
import { PageContainer } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Collection" };

/** collection/{id}: a player's collection book (or ?view=checklist). */
export default async function UserCollectionPage({
	params,
	searchParams,
}: {
	params: Promise<{ user: string }>;
	searchParams: Promise<{ view?: string }>;
}) {
	const [{ user }, { view }] = await Promise.all([params, searchParams]);
	return (
		<PageContainer>
			<CollectionBook
				user={decodeURIComponent(user)}
				view={view === "checklist" ? "checklist" : "book"}
			/>
		</PageContainer>
	);
}
