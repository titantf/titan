import type { Metadata } from "next";

import { CalendarForm } from "@/components/events/calendar-form";
import { RequireSignIn } from "@/components/events/require-sign-in";
import { PageContainer, PageHeader } from "@/components/site/page-header";

export const metadata: Metadata = { title: "New Calendar Post" };

export default function NewCalendarPostPage() {
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader description="Admins only." title="New calendar post" />
			<RequireSignIn callbackURL="/calendar/new">
				<CalendarForm />
			</RequireSignIn>
		</PageContainer>
	);
}
