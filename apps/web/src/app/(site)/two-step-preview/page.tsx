import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PREVIEW_STATES } from "@/components/security/two-step/sample-two-step";
import { TwoStepPreview } from "@/components/security/two-step/two-step-preview";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Two-step verification preview",
};

const HOUR_MS = 3_600_000;

/**
 * Dev only: two-step verification on sample data (no API call), for
 * screenshots and design review. `?state=` picks the screen: off, setup,
 * codes, on, sale, sign-in, recovery, staff, staff-banner, staff-blocked.
 * Production answers 404.
 */
export default async function TwoStepPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { state } = await searchParams;
	const picked = PREVIEW_STATES.find((s) => s.id === state)?.id ?? "off";
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
	return <TwoStepPreview key={picked} now={now} state={picked} />;
}
