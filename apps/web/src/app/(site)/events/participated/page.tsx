import type { Metadata } from "next";

import { EventTable } from "@/components/events/event-table";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Participated Events" };

export default function ParticipatedEventsPage() {
	return (
		<PageContainer>
			<EventsNav />
			<PageHeader
				description="Events you responded to (going, interested or can't go)."
				title="Participated"
			/>
			<RequireSignIn callbackURL="/events/participated">
				<EventTable
					empty={{
						description: "Register for an event from the calendar.",
						title: "No events yet",
					}}
					endpoint="/api/events/participated"
					showHost
					showRsvp
				/>
			</RequireSignIn>
		</PageContainer>
	);
}
