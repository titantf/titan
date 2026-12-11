import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DailyCoinCard } from "@/components/daily-games/daily-coin-card";
import { DailyGamesPreview } from "@/components/daily-games/daily-games-preview";
import { DailyGamesSkeleton } from "@/components/daily-games/daily-games-skeleton";
import type { SampleStateName } from "@/components/daily-games/sample-daily-games";
import {
	SAMPLE_NOW,
	SAMPLE_STATES,
	sampleState,
} from "@/components/daily-games/sample-daily-games";
import { coinStatus } from "@/components/daily-games/status";
import { PageContainer } from "@/components/site/page-header";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Daily Games preview",
};

/** The states the one-row coin card is shown in under `?show=card`. */
const CARD_STATES: SampleStateName[] = [
	"unclaimed",
	"ready",
	"spent",
	"all-played",
];

/**
 * Dev only: Daily Games on sample data (no API call), for screenshots and
 * design review. `?state=` picks the sample: ready (default), unclaimed,
 * missed, spent, all-played, bonus-due, week-complete, signed-out.
 * `?show=loading` is the loading skeleton and `?show=card` the one-row coin
 * card meant for the Daily tasks page and the home rail. The sample has its
 * own fixed clock, so the server and the browser draw the same page.
 * Production answers 404.
 */
export default async function DailyGamesPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ show?: string; state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { show, state } = await searchParams;
	if (show === "loading") {
		return <DailyGamesSkeleton />;
	}
	if (show === "card") {
		return (
			<PageContainer className="max-w-md space-y-3">
				{CARD_STATES.map((name) => {
					const sample = sampleState(name);
					return sample ? (
						<DailyCoinCard key={name} status={coinStatus(sample, SAMPLE_NOW)} />
					) : null;
				})}
			</PageContainer>
		);
	}
	const picked: SampleStateName =
		SAMPLE_STATES.find((s) => s === state) ?? "ready";
	return <DailyGamesPreview key={picked} state={picked} />;
}
