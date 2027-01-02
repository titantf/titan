import { RedPacketSlot } from "@/components/lunar-new-year/red-packet-slot";
import { PetTripsNow } from "@/components/pets/expeditions/pet-trips-now";
import type { FeedTab } from "@/components/social/feed-tabs";
import { PageSponsor } from "@/components/sponsor/page-sponsor";
import { TitanBirthdaySlot } from "@/components/titan-birthday/titan-birthday-slot";
import type { PageQuery } from "@/lib/feed-query";

import { TimelineFeed } from "./feed-chunk";
import { Timeline } from "./timeline";

/** Home of a signed-in player, open on one tab of the feed (`/`, `/feed/<tab>`). */
export function HomeTimeline({
	now,
	query,
	tab,
}: {
	now: number;
	query: PageQuery;
	tab: FeedTab;
}) {
	return (
		<>
			<TitanBirthdaySlot now={now} signedIn />
			<RedPacketSlot now={now} signedIn />
			<PetTripsNow className="mb-6" />
			<PageSponsor surface="home" />
			<Timeline Feed={TimelineFeed} query={query} tab={tab} variant="home" />
		</>
	);
}
