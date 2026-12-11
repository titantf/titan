import type { Metadata } from "next";

import { Timeline } from "@/components/social/timeline";

export const metadata: Metadata = {
	description:
		"Public activity: posts, events and announcements from the community.",
	title: "Home",
};

/**
 * Home, like the old home.php: the public activity timeline, composer and
 * right column. Where sign-in lands by default; signed-out visitors may read
 * it too. `/activity` redirects here.
 */
export default function HomePage() {
	return <Timeline variant="home" />;
}
