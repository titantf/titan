import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CalendarPostView } from "@/components/events/calendar-views";
import type { CalendarDetail } from "@/components/events/types";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

const load = (id: string) =>
	OBJECT_ID_RE.test(id)
		? apiGetOrNull<CalendarDetail>(`/api/events/calendar/${id}`)
		: Promise.resolve(null);

export async function generateMetadata({
	params,
}: PageProps<"/calendar/[id]">): Promise<Metadata> {
	const detail = await load((await params).id);
	return detail
		? { title: `${detail.post.title} - Calendar` }
		: { title: "Calendar" };
}

export default async function CalendarPostPage({
	params,
}: PageProps<"/calendar/[id]">) {
	const { id } = await params;
	if (!OBJECT_ID_RE.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<CalendarDetail>(
		`/api/events/calendar/${id}`,
		undefined,
		{ callbackURL: `/calendar/${id}` }
	);
	return (
		<PageContainer className="max-w-3xl">
			<CalendarPostView detail={detail} />
		</PageContainer>
	);
}
