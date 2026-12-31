import type { Metadata } from "next";

import { EventForm } from "@/components/events/event-form";
import { EventsNav } from "@/components/events/events-nav";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description: "Host an event for the Titan community.",
	path: "/events/new",
	title: "New event",
});

export default function NewEventPage() {
	return (
		<PageContainer className="max-w-4xl">
			<EventsNav />
			<PageHeader
				description="Host an event for the community."
				title="New event"
			/>
			<RequireSignIn
				callbackURL="/events/new"
				description="Sign in with Steam to host an event."
			>
				<EventForm />
			</RequireSignIn>
		</PageContainer>
	);
}
