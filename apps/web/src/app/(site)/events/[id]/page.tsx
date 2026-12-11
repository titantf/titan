import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EventDetailView } from "@/components/events/event-detail";
import type { EventDetail } from "@/components/events/types";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

async function load(id: string) {
	if (!OBJECT_ID_RE.test(id)) {
		return null;
	}
	return await apiGetOrNull<EventDetail>(`/api/events/${id}`);
}

export async function generateMetadata({
	params,
}: PageProps<"/events/[id]">): Promise<Metadata> {
	const detail = await load((await params).id);
	if (!detail) {
		return { title: "Event" };
	}
	return {
		description: detail.event.excerpt || "Community event.",
		openGraph: detail.event.banner
			? { images: [detail.event.banner] }
			: undefined,
		title: detail.event.title,
	};
}

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
	const { id } = await params;
	await redirectLegacyId("event", id, (to) => `/events/${to}`);
	if (!OBJECT_ID_RE.test(id)) {
		notFound();
	}
	const detail = await apiGetForPage<EventDetail>(
		`/api/events/${id}`,
		undefined,
		{
			callbackURL: `/events/${id}`,
		}
	);
	return (
		<PageContainer>
			<EventDetailView detail={detail} />
		</PageContainer>
	);
}
