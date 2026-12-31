import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EventForm } from "@/components/events/event-form";
import { EventsNav } from "@/components/events/events-nav";
import type { EventForEdit } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Edit event" };

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

export default async function EditEventPage({
	params,
}: PageProps<"/events/[id]/edit">) {
	const { id } = await params;
	if (!OBJECT_ID_RE.test(id)) {
		notFound();
	}
	const event = await apiGetForPage<EventForEdit>(
		`/api/events/${id}/edit`,
		undefined,
		{ callbackURL: `/events/${id}/edit` }
	);
	return (
		<PageContainer className="max-w-4xl">
			<EventsNav />
			<PageHeader
				description={
					event.id === id
						? undefined
						: "Editing an occurrence edits the whole series."
				}
				title="Edit event"
			/>
			<EventForm eventId={event.id} initial={event} />
		</PageContainer>
	);
}
