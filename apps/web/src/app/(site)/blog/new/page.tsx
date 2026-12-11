import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { BlogEditor } from "@/components/social/content-editor";
import type { BlogCard, ListResponse } from "@/components/social/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "New blog post" };

export default async function NewBlogPage() {
	const { canEdit } = await apiGet<ListResponse<BlogCard>>("/api/social/blog");
	if (!canEdit) {
		notFound();
	}
	return (
		<PageContainer>
			<PageHeader title="New blog post" />
			<BlogEditor />
		</PageContainer>
	);
}
