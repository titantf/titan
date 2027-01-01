"use client";

import { CHALLENGE_TITLE_MAX } from "@hype/contracts/challenge-now-limits";
import type { Party } from "@hype/contracts/party";
import type { ServerQueueMatch } from "@hype/contracts/server-queue";
import { SERVER_QUEUE_TITLE_MAX } from "@hype/contracts/server-queue-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, SwordsIcon, UsersIcon, ZapIcon } from "lucide-react";

import { useInGame } from "@/hooks/use-in-game";
import { useServerNow } from "@/hooks/use-server-now";
import { platform } from "@/lib/platform";

import { announceJoin } from "../announce-join";
import {
	useLeaveChallenge,
	useStartChallenge,
} from "../challenge-now/use-challenge";
import { rememberOpened } from "../queue/queue-storage";
import { useJoinQueue, useLeaveQueue } from "../queue/use-queue";
import {
	footLines,
	mayStop,
	myselfIn,
	playLine,
	readiness,
	startWith,
	type Waits,
} from "./party-model";
import { useSetReady, useWaits } from "./use-party";

const BIG = "h-12 rounded-[14px] px-5 text-base max-md:h-11";
const BRAND = "bg-brand text-brand-foreground hover:bg-brand/90";

function JoinNow({ match }: { match: ServerQueueMatch }) {
	// The game's own browser cannot open a connect link.
	if (useInGame()) {
		return (
			<p className="text-sm">
				Close this page and type <code>!party</code> in chat to go there.
			</p>
		);
	}
	return (
		<Button
			className={cn(BIG, BRAND)}
			onClick={() => {
				if (announceJoin()) {
					rememberOpened(match.id);
					platform().joinServer(match.connectUrl);
				}
			}}
		>
			Join now
		</Button>
	);
}

/** The leader stops what they started, a member their own wait. */
function StopButton({ waits }: { waits: Waits }) {
	const leaveQueue = useLeaveQueue();
	const leaveChallenge = useLeaveChallenge();
	const queued = waits.queue?.state === "waiting";
	const leave = queued ? leaveQueue : leaveChallenge;
	return (
		<Button
			busy={leave.isPending}
			className={BIG}
			onClick={() => leave.mutate()}
			variant="secondary"
		>
			{queued ? "Leave queue" : "Cancel"}
		</Button>
	);
}

/** What the leader starts, once everybody who is there is ready. */
function StartButton({ onPick, party }: { onPick: () => void; party: Party }) {
	const queue = useJoinQueue();
	const challenge = useStartChallenge();
	const { all, away, here } = readiness(party);
	const how = startWith(party);
	if (how === "pick" || !party.target) {
		return (
			<Button className={cn(BIG, BRAND)} onClick={onPick}>
				Pick what to play
			</Button>
		);
	}
	const target = party.challenge;
	if (how === "challenge" && target) {
		return (
			<Button
				busy={challenge.isPending}
				className={cn(BIG, BRAND)}
				disabled={!all}
				onClick={() =>
					challenge.mutate({
						target,
						title: party.title.slice(0, CHALLENGE_TITLE_MAX),
						wants: party.target ?? undefined,
					})
				}
			>
				<SwordsIcon aria-hidden="true" />
				Challenge now
			</Button>
		);
	}
	return (
		<Button
			busy={queue.isPending}
			className={cn(BIG, BRAND)}
			disabled={!all}
			onClick={() =>
				queue.mutate({
					serverIds: [],
					target: party.target ?? undefined,
					title: party.title.slice(0, SERVER_QUEUE_TITLE_MAX),
				})
			}
		>
			<UsersIcon aria-hidden="true" />
			{away > 0 ? `Queue with ${here}` : "Queue"}
		</Button>
	);
}

/** Ready up, and the same press back. */
export function ReadyButton({
	className,
	ready,
	steamId,
}: {
	className?: string;
	ready: boolean;
	steamId: string | null;
}) {
	const { mutate } = useSetReady(steamId);
	return (
		<Button
			aria-pressed={ready}
			className={cn(BIG, !ready && BRAND, className)}
			onClick={() => mutate(!ready)}
			variant={ready ? "secondary" : "default"}
		>
			{ready ? <CheckIcon aria-hidden="true" /> : null}
			{ready ? "Ready" : "Ready up"}
		</Button>
	);
}

/** Where the party stands, and the one thing to press now. */
export function PartyFoot({
	onPick,
	party,
	steamId,
}: {
	/** Opens the picker of what to play. */
	onPick: () => void;
	party: Party;
	steamId: string | null;
}) {
	const now = useServerNow();
	const waits = useWaits();
	const playing = playLine(party.play, waits, now);
	const match = waits.queue?.match ?? waits.challenge?.match ?? null;
	const words = playing
		? { line: party.title || party.play?.title || "", title: playing.text }
		: footLines(party);
	const buttons = () => {
		if (playing) {
			if (playing.ready && match) {
				return <JoinNow match={match} />;
			}
			return mayStop(party, waits) ? <StopButton waits={waits} /> : null;
		}
		return party.leading ? (
			<StartButton onPick={onPick} party={party} />
		) : (
			<ReadyButton
				ready={myselfIn(party, steamId)?.ready ?? false}
				steamId={steamId}
			/>
		);
	};
	return (
		<div className="flex items-center gap-3">
			<div className="min-w-0 flex-1" role="status">
				<p className="flex items-center gap-1.5 font-semibold text-sm tabular-nums">
					{playing?.ready ? (
						<ZapIcon aria-hidden="true" className="size-4 text-brand" />
					) : null}
					{words.title}
				</p>
				<p className="line-clamp-2 text-muted-foreground text-xs">
					{words.line}
				</p>
			</div>
			<div className="flex shrink-0 gap-2">{buttons()}</div>
		</div>
	);
}
