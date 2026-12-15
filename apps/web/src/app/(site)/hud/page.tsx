import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { HudBuilderLazy } from "@/components/tf2/hud/hud-builder-lazy";
import { HudWaiting } from "@/components/tf2/hud/hud-waiting";
import { ValveNotice } from "@/components/tf2/valve-notice";
import { getFeatureFlags } from "@/lib/feature-flags";

export const metadata: Metadata = {
	description:
		"Build your own TF2 HUD: move and size every element on every screen, pick colours and your own fonts, then download it for tf/custom.",
	title: "HUD builder",
};

// Works signed out: the layout and its fonts are kept in the browser. Not
// found while the `hudBuilder` flag is off (no HUD files on the server), so
// the page never shows a builder that cannot build.
export default async function HudBuilderPage() {
	if (!(await getFeatureFlags()).hudBuilder) {
		notFound();
	}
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
