import type { CursorPage } from "@hype/contracts/pagination";
import type { Metadata } from "next";
import { CalendarList } from "@/components/events/calendar-views";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import type { CalendarListItem } from "@/components/events/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { AdventEntry } from "@/components/xmas/advent/advent-entry";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The Titan calendar: Townhall announcements for our Team Fortress 2 community, newest first, each with its banner, its date and the full post behind it.",
	path: "/calendar",
	title: "Calendar",
});

export default async function CalendarPage({
	searchParams,
}: PageProps<"/calendar">) {
	const drafts = (await searchParams).drafts === "1";
	// A failed first page renders the client's retryable error state.
	const initial = await apiGet<CursorPage<CalendarListItem>>(
		"/api/events/calendar",
		{ drafts: drafts ? "1" : undefined }
	).catch(() => null);
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					{ name: "Events", path: "/events" },
					{ name: "Calendar", path: "/calendar" },
				])}
			/>
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description="Townhall announcements, newest first."
				title="Calendar"
			/>
			<AdventEntry className="mb-4" />
			<CalendarList drafts={drafts} initial={initial} />
		</PageContainer>
	);
}
