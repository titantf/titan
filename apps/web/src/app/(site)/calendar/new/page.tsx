import type { Metadata } from "next";

import { CalendarForm } from "@/components/events/calendar-form";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata({
	description: "Staff write a post for the Titan calendar here.",
	path: "/calendar/new",
	title: "New calendar post",
});

export default function NewCalendarPostPage() {
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader description="Admins only." title="New calendar post" />
			<RequireSignIn
				callbackURL="/calendar/new"
				description="Sign in with a staff account to write a calendar post."
			>
				<CalendarForm />
			</RequireSignIn>
		</PageContainer>
	);
}
