import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EventDetailView } from "@/components/events/event-detail";
import type { EventDetail } from "@/components/events/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { redirectLegacyId } from "@/lib/legacy-links";
import { pageMetadata } from "@/lib/seo";
import { eventNode } from "@/lib/seo-schema";
import {
	eventDescription,
	firstText,
	isoOrUndefined,
} from "@/lib/seo-schema-content";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

async function load(id: string) {
	if (!OBJECT_ID_RE.test(id)) {
		return null;
	}
	return await apiGetOrNull<EventDetail>(`/api/events/${id}`);
}

type Event = EventDetail["event"];

/** The day and the host, then the excerpt or the description's text. */
const descriptionOf = (event: Event) =>
	eventDescription({
		allDay: event.allDay,
		endsAt: event.endsAt,
		host: event.host?.name,
		startAt: event.startAt,
		text: firstText(event.excerpt, event.description),
	}) || `${event.title}, a titan.tf community event.`;

export async function generateMetadata({
	params,
}: PageProps<"/events/[id]">): Promise<Metadata> {
	const detail = await load((await params).id);
	if (!detail) {
		return { title: "Event not found" };
	}
	return pageMetadata({
		description: descriptionOf(detail.event),
		// opengraph-image.tsx next to this page shares the banner.
		image: null,
		// Staff and the host still open a deleted or unapproved event, the
		// members of a guild its own events.
		noindex:
			detail.event.deleted ||
			detail.event.pending ||
			Boolean(detail.event.guild),
		path: `/events/${(await params).id}`,
		title: detail.event.title,
	});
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
	const { event } = detail;
	const path = `/events/${event.id}`;
	const startDate = isoOrUndefined(event.startAt);
	return (
		<PageContainer>
			<JsonLd
				data={[
					...(startDate && !event.guild
						? [
								eventNode({
									description: firstText(event.excerpt, event.description),
									endDate: isoOrUndefined(event.endsAt),
									image: event.banner || null,
									name: event.title,
									path,
									startDate,
								}),
							]
						: []),
					breadcrumbList([
						{ name: "Events", path: "/events" },
						{ name: event.title, path },
					]),
				]}
			/>
			<EventDetailView detail={detail} />
		</PageContainer>
	);
}
