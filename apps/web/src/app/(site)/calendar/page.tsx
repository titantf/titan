import type { CursorPage } from "@hype/contracts/pagination";
import type { Metadata } from "next";
import { CalendarList } from "@/components/events/calendar-views";
import { EventsNav, NewEventButton } from "@/components/events/events-nav";
import type { CalendarListItem } from "@/components/events/types";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { AdventEntry } from "@/components/xmas/advent/advent-entry";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "See the list of calendar events.",
	title: "Calendar",
};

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
			<EventsNav />
			<PageHeader
				actions={<NewEventButton />}
				description="Townhall announcements and seasonal events."
				title="Calendar"
			/>
			<AdventEntry className="mb-4" />
			<CalendarList drafts={drafts} initial={initial} />
		</PageContainer>
	);
}
