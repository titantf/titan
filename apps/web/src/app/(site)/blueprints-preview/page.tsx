import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlueprintsPreview } from "@/components/blueprints/blueprints-preview";
import { BlueprintsSkeleton } from "@/components/blueprints/blueprints-skeleton";
import type { SampleState } from "@/components/blueprints/sample-state";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Blueprints preview",
};

const STATES: SampleState[] = ["ready", "none", "stale", "limit", "signed-out"];
const HOUR_MS = 3_600_000;

/**
 * Dev only: Blueprints (crafting) on sample data (no API call), for
 * screenshots and design review. `?state=none` is a player who cannot craft
 * anything yet, `?state=stale` opens a filled sheet where one picked item was
 * sold meanwhile, `?state=limit` has both daily limits used up (open
 * `legendary-forge`), `?state=signed-out` is a visitor, `?state=loading` is
 * the skeleton. `?open=<blueprint id>` starts on that blueprint's workbench.
 * Production answers 404.
 */
export default async function BlueprintsPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ open?: string; state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { open, state } = await searchParams;
	if (state === "loading") {
		return <BlueprintsSkeleton />;
	}
	const picked = STATES.find((s) => s === state) ?? "ready";
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
	return (
		<BlueprintsPreview
			key={`${picked}:${open ?? ""}`}
			now={now}
			open={open}
			state={picked}
		/>
	);
}
