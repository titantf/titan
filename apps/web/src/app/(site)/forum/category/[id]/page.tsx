// Legacy forum.php?category=<id> (forum/category/<id>): feeds filtered by tag.
import type { Metadata } from "next";
import type { ForumSearchParams } from "@/components/forum/forum-list-page";
import { ForumListPage } from "@/components/forum/forum-list-page";
import type { Category } from "@/components/forum/types";
import { apiGetPublic } from "@/lib/api";

export async function generateMetadata({
	params,
}: {
	params: Promise<{ id: string }>;
}): Promise<Metadata> {
	const { id } = await params;
	try {
		// The same cached list the page itself renders from (one shared read,
		// not a second per-render call for categories/:id).
		const { items } = await apiGetPublic<{ items: Category[] }>(
			"/api/forum/categories"
		);
		const category = items.find(
			(c) => c.id === id || String(c.legacyId) === id
		);
		if (!category) {
			return { title: "Forum" };
		}
		return {
			description: category.description,
			title: `${category.name} · Forum`,
		};
	} catch {
		return { title: "Forum" };
	}
}

export default async function ForumCategoryPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: ForumSearchParams;
}) {
	const { id } = await params;
	return <ForumListPage categoryId={id} searchParams={searchParams} />;
}
