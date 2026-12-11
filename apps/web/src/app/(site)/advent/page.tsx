// Advent calendar: one door a day (UTC), opened after 30 minutes of play.
// Anyone can see the scene; opening a door needs a session (the client asks).
import type { AdventState } from "@hype/contracts/advent";
import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { AdventCalendar } from "@/components/xmas/advent/advent-calendar";
import { utcDayRange } from "@/components/xmas/shared/season";
import { apiGet } from "@/lib/api";

const MINUTES = ADVENT_PLAY_SECONDS / 60;

export const metadata: Metadata = {
	description: `One door a day until Christmas. Play ${MINUTES} minutes on a Titan server and open the day's door.`,
	title: "Advent calendar",
};

export default async function AdventPage() {
	// A failed first load renders the client's retryable error state.
	const initial = await apiGet<AdventState>("/api/advent").catch(() => null);
	const calendar = initial?.calendar ?? null;
	return (
		<PageContainer>
			<PageHeader
				description={
					calendar
						? `One door a day, ${utcDayRange(calendar.firstDate, calendar.lastDate)}. Play ${MINUTES} minutes on a Titan server and open the day's door.`
						: "One door a day until Christmas."
				}
				title="Advent calendar"
			/>
			<AdventCalendar initial={initial} />
		</PageContainer>
	);
}
