import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CalendarForm } from "@/components/events/calendar-form";
import type { CalendarDetail } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Edit Calendar Post" };

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

export default async function EditCalendarPostPage({
	params,
}: PageProps<"/calendar/[id]/edit">) {
	const { id } = await params;
	if (!OBJECT_ID_RE.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<CalendarDetail>(
		`/api/events/calendar/${id}`,
		undefined,
		{ callbackURL: `/calendar/${id}/edit` }
	);
	if (!detail.canEdit) {
		notFound();
	}
	const { post } = detail;
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader title="Edit calendar post" />
			<CalendarForm
				initial={{
					banner: post.banner,
					content: post.content,
					patchId: post.patchId,
					pinned: post.pinned,
					title: post.title,
					visible: post.visible,
				}}
				postId={post.id}
			/>
		</PageContainer>
	);
}
