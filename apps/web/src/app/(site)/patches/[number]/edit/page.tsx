import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PatchEditor } from "@/components/social/content-editor";
import type { PatchDetail } from "@/components/social/types";
import { apiGetOrNull } from "@/lib/api";

export const metadata: Metadata = { title: "Edit patch note" };

export default async function EditPatchPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const number = decodeURIComponent((await params).number);
	const data = await apiGetOrNull<{ patch: PatchDetail; canEdit: boolean }>(
		`/api/social/patches/${encodeURIComponent(number)}`
	);
	if (!data?.canEdit) {
		notFound();
	}
	const { patch } = data;
	return (
		<PageContainer>
			<PageHeader title={`Edit patch ${patch.number}`} />
			<PatchEditor
				initial={{
					banner: patch.banner,
					blogId: patch.blog?.id ?? "",
					content: patch.content,
					number: patch.number,
					pinned: patch.pinned,
					title: patch.title,
					visible: patch.visible,
				}}
				number={patch.number}
			/>
		</PageContainer>
	);
}
