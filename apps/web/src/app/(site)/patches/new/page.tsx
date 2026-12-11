import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PatchEditor } from "@/components/social/content-editor";
import type { ListResponse, PatchCard } from "@/components/social/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "New patch note" };

export default async function NewPatchPage() {
	const { canEdit } = await apiGet<ListResponse<PatchCard>>(
		"/api/social/patches"
	);
	if (!canEdit) {
		notFound();
	}
	return (
		<PageContainer>
			<PageHeader title="New patch note" />
			<PatchEditor />
		</PageContainer>
	);
}
