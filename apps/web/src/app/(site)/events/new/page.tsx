import type { Metadata } from "next";

import { EventForm } from "@/components/events/event-form";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "New Event" };

export default function NewEventPage() {
	return (
		<PageContainer className="max-w-4xl">
			<PageHeader
				description="Host an event for the community."
				title="New Event"
			/>
			<EventsNav />
			<RequireSignIn callbackURL="/events/new">
				<EventForm />
			</RequireSignIn>
		</PageContainer>
	);
}
