import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { BlogEditor } from "@/components/social/content-editor";
import type { BlogDetail } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Edit blog post" };

export default async function EditBlogPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const data = await apiGetOrNull<{ blog: BlogDetail; canEdit: boolean }>(
		`/api/social/blog/${encodeURIComponent(id)}`
	);
	if (!data?.canEdit) {
		notFound();
	}
	const { blog } = data;
	return (
		<PageContainer>
			<PageHeader title="Edit blog post" />
			<BlogEditor
				id={blog.id}
				initial={{
					banner: blog.banner,
					content: blog.content,
					patchNumber: blog.patch?.number ?? "",
					pinned: blog.pinned,
					title: blog.title,
					visible: blog.visible,
				}}
			/>
		</PageContainer>
	);
}
