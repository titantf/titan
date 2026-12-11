"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { toast } from "@/lib/toast";

import { LiveTradeView } from "./live-trade-view";
import { PreviewControls } from "./preview-controls";
import { sampleCandidates } from "./sample-items";
import type { SampleState } from "./sample-trade";
import { IncomingInvite } from "./trade-invite";
import { LiveTradeLobby } from "./trade-lobby";
import type { ViewerAction } from "./trade-machine";
import { otherSeat } from "./types";
import { useTradeSim } from "./use-trade-sim";

const previewHref = (state: SampleState) =>
	`/live-trade-preview?state=${state}` as Route;

/**
 * The live trade on sample data (dev preview, no API call). The other
 * player is a script: they accept, put items down, talk, change their mind
 * and press Ready, and every button of the viewer works on the real state
 * machine, so the whole flow can be played by hand.
 */
export function LiveTradePreview({
	controls,
	freeze,
	now,
	seed,
	state,
}: {
	/** Show the reviewer's panel under the page. */
	controls: boolean;
	freeze: boolean;
	/** The page's clock, read once on the server. */
	now: number;
	seed: number;
	state: SampleState;
}) {
	const router = useRouter();
	const preview = useTradeSim({ freeze, now, seed, state });
	const { session, sim } = preview;
	const { trade } = sim;
	const invited = session.you === "blu";
	const partner = session.players[otherSeat(session.you)].name;
	// The invited player is somewhere else on the site until they accept.
	const elsewhere =
		!trade ||
		(invited &&
			(trade.phase === "invited" ||
				trade.end?.reason === "declined" ||
				trade.end?.reason === "invite_expired"));

	const onAction = (action: ViewerAction) => {
		preview.onAction(action);
		if (action.type === "decline") {
			toast(`You declined ${partner}'s invite.`);
		}
	};
	// `run` makes a new page key, so the same state starts over.
	const invite = () =>
		router.push(`${previewHref("play")}&run=${Date.now()}` as Route);

	return (
		<>
			{elsewhere ? (
				<PageContainer>
					<PageHeader
						description="Trade with another player at one table, in real time. Both of you see every change, both press Ready, both confirm."
						title="Live trade"
					/>
					<LiveTradeLobby
						candidates={sampleCandidates(now)}
						onInvite={invite}
						onInviteByName={invite}
						signedIn={state !== "signed-out"}
					/>
					{trade?.phase === "invited" ? (
						<IncomingInvite
							now={sim.now}
							onAction={onAction}
							session={session}
							trade={trade}
						/>
					) : null}
				</PageContainer>
			) : (
				<LiveTradeView
					messages={sim.messages}
					now={sim.now}
					onAction={onAction}
					onAgain={invite}
					onSend={preview.onSend}
					session={session}
					trade={trade}
				/>
			)}
			{controls ? (
				<PreviewControls
					onMove={preview.partnerMove}
					onPause={preview.setPaused}
					onSpeed={preview.setSpeed}
					partner={partner}
					paused={preview.paused}
					speed={preview.speed}
					state={state}
				/>
			) : null}
		</>
	);
}
