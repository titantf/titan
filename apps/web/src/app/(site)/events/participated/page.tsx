import type { Metadata } from "next";

import { EventTable } from "@/components/events/event-table";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "Participated Events" };

export default function ParticipatedEventsPage() {
	return (
		<PageContainer>
			<PageHeader
				description="Events you responded to (going, interested or can't go)."
				title="Participated"
			/>
			<EventsNav />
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
