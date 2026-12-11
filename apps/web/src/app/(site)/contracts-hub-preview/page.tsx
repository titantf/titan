import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContractsHubPreview } from "@/components/contracts-hub/contracts-hub-preview";
import type { SampleState } from "@/components/contracts-hub/sample-hub";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Contracts hub preview",
};

const STATES: SampleState[] = ["busy", "empty", "signed-out", "loading"];

/**
 * Dev only: the contracts hub on sample data (no API call), for screenshots
 * and design review. `?state=empty` is a player who holds nothing yet,
 * `?state=signed-out` a visitor, `?state=loading` the skeleton. Production
 * answers 404.
 */
export default async function ContractsHubPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { state } = await searchParams;
	const picked = STATES.find((s) => s === state) ?? "busy";
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / 1000) * 1000;
	return <ContractsHubPreview key={picked} now={now} state={picked} />;
}
