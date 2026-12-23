// Countdown to the next map rotation update (#427), above the map list. Staff
// set the date in Admin > Servers > Maps; nothing shows when none is set.
import type { MapNextUpdate } from "@hype/contracts/maps";
import { CalendarClockIcon } from "lucide-react";

import { Countdown } from "@/components/casino/countdown";
import { apiGetPublic } from "@/lib/api";

export async function NextUpdateBand() {
	let next: MapNextUpdate | null = null;
	try {
		next = await apiGetPublic<MapNextUpdate>("/api/maps/next-update");
	} catch {
		// A missing countdown is fine; the list still shows.
		return null;
	}
	if (!next?.at) {
		return null;
	}
	return (
		<div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-card px-4 py-3 text-sm">
			<CalendarClockIcon aria-hidden className="size-4 text-primary" />
			<span className="font-medium">Next map update in</span>
			<Countdown endedLabel="Any moment now" to={next.at} />
			{next.note ? (
				<span className="text-muted-foreground">{next.note}</span>
			) : null}
		</div>
	);
}
