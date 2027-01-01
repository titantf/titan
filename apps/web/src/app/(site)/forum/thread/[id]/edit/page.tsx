// Legacy forum/thread/<id>?edit — edit form for the author (and admins, #1172).
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";

import { ThreadForm } from "@/components/forum/thread-form";
import type { Category, ThreadDetail } from "@/components/forum/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { apiGetOrNull, apiGetPublicForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = { ...NOINDEX, title: "Edit thread · Forum" };

export default async function EditThreadPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const [me, detail, categories] = await Promise.all([
		getMe(),
		apiGetOrNull<ThreadDetail>(`/api/forum/threads/${encodeURIComponent(id)}`),
		apiGetPublicForPage<{ items: Category[] }>("/api/forum/categories"),
	]);
	if (!me) {
		return (
			<PageContainer className="max-w-3xl">
				<PageHeader title="Edit thread" />
				<SignInRequired
					callbackURL={`/forum/thread/${encodeURIComponent(id)}/edit`}
				/>
			</PageContainer>
		);
	}
	if (detail?.thread.deleted !== 0) {
		notFound();
	}
	if (!detail.viewer.canEdit) {
		redirect(`/forum/thread/${detail.thread.id}` as Route);
	}
	const { thread } = detail;
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader title="Edit thread" />
			<ThreadForm
				categories={categories.items}
				initial={{
					allowReactions: thread.allowReactions !== false,
					id: thread.id,
					locked: thread.locked,
					message: thread.message,
					pinned: thread.pinned,
					tagIds: thread.tags.map((t) => t.id),
					title: thread.title,
				}}
			/>
		</PageContainer>
	);
}
