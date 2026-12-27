import type { Metadata } from "next";

import { MissionMaker } from "@/components/mvm/mission-maker";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Build Mann vs. Machine missions wave by wave, with robots, tanks and live checks. Download the .pop file, or save the mission to your account and share it.",
	path: "/studio/missions",
	title: "Mission Maker",
});

// A tab of Studio (the layout above draws its header and tabs). Works signed
// out: drafts are kept in the browser, and signing in saves them to the
// account. `?m=<slug>` opens a saved mission (the share link), and
// `?copy=<workshop id>` a copy of a Workshop mission as a new one.
export default function MissionMakerPage() {
	return <MissionMaker />;
}
