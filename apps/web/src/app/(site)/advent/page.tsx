// Advent calendar: one door a day (UTC), opened after 30 minutes of play.
// Anyone can see the scene; opening a door needs a session (the client asks).
import type { AdventState } from "@hype/contracts/advent";
import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import type { Metadata } from "next";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { AdventCalendar } from "@/components/xmas/advent/advent-calendar";
import { calendarIntro } from "@/components/xmas/advent/copy";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

const MINUTES = ADVENT_PLAY_SECONDS / 60;

// Search results and shared links keep this text all year, so it names the days.
export const metadata: Metadata = pageMetadata({
	description: `Titan's Advent Calendar: one door a day from 1 to 25 December. Play ${MINUTES} minutes on a Titan TF2 server on a door's day to open it and collect what is behind it.`,
	path: "/advent",
	title: "Advent Calendar",
});

export default async function AdventPage() {
	// A failed first load renders the client's retryable error state.
	const initial = await apiGet<AdventState>("/api/advent").catch(() => null);
	const calendar = initial?.calendar ?? null;
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([{ name: "Advent Calendar", path: "/advent" }])}
			/>
			<PageHeader
				description={
					calendar
						? calendarIntro(calendar)
						: "One door a day from 1 to 25 December."
				}
				title="Advent Calendar"
			/>
			<AdventCalendar initial={initial} />
		</PageContainer>
	);
}
