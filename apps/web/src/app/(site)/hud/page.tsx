import type { Metadata } from "next";
import { Suspense } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { HudBuilderLazy } from "@/components/tf2/hud/hud-builder-lazy";
import { HudWaiting } from "@/components/tf2/hud/hud-waiting";
import { ValveNotice } from "@/components/tf2/valve-notice";

export const metadata: Metadata = {
	description:
		"Build your own TF2 HUD: move and size every element on every screen, pick colours and your own fonts, then download it for tf/custom.",
	title: "HUD builder",
};

// Works signed out: the layout and its fonts are kept in the browser. While
// the `hudBuilder` flag is off the layout sends visitors to the downloads.
export default function HudBuilderPage() {
	return (
		<PageContainer>
			<PageHeader title="HUD builder" />
			<Suspense fallback={<HudWaiting />}>
				<HudBuilderLazy />
			</Suspense>
			<ValveNotice />
		</PageContainer>
	);
}
