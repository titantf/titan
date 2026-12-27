"use client";

import type {
	ChallengeState,
	ChallengeTarget,
} from "@hype/contracts/challenge-now";
import { Button } from "@hype/ui/components/button";
import { useEffect, useRef, useState } from "react";

import { useServerNow } from "@/hooks/use-server-now";
import { toast } from "@/lib/toast";

import { useParty } from "../party/use-party";
import { BottomBar, ConnectBar, LeaveButton } from "../queue/connect-bar";
import { isQueued } from "../queue/queue-model";
import { rememberChallenge, wasChallenging } from "../queue/queue-storage";
import { useServerQueue } from "../queue/use-queue";
import {
	challengeNews,
	endedWords,
	isAsked,
	waitingWords,
} from "./challenge-model";
import {
	useChallenge,
	useLeaveChallenge,
	useStartChallenge,
} from "./use-challenge";

const LABEL = "Challenge now";

function WaitingBar({ state }: { state: ChallengeState }) {
	const now = useServerNow();
	const leave = useLeaveChallenge();
	const waited = now - new Date(state.joinedAt ?? now).getTime();
	return (
		<BottomBar
			actions={
				<LeaveButton leave={leave}>
					{state.state === "waiting" ? "Leave line" : "Cancel"}
				</LeaveButton>
			}
			label={LABEL}
			{...waitingWords(state, waited)}
		/>
	);
}

/** It ended without a game: said until the player closes it or tries again. */
function EndedBar({
	onClose,
	state,
	target,
}: {
	onClose: () => void;
	state: ChallengeState;
	target: ChallengeTarget;
}) {
	const start = useStartChallenge();
	const words = endedWords(state);
	return words ? (
		<BottomBar
			actions={
				<>
					<Button className="flex-1" onClick={onClose} variant="outline">
						Close
					</Button>
					<Button
						busy={start.isPending}
						className="flex-1"
						onClick={() => start.mutate({ target, title: state.title })}
					>
						Try again
					</Button>
				</>
			}
			label={LABEL}
			{...words}
		/>
	) : null;
}

/** Toasts for what the bar itself does not show, and how the last one ended. */
function useChallengeNews(state: ChallengeState | undefined) {
	const before = useRef<ChallengeState | undefined>(undefined);
	const [ended, setEnded] = useState<ChallengeState | null>(null);
	useEffect(() => {
		if (!state) {
			return;
		}
		const news = challengeNews(before.current, state);
		before.current = state;
		rememberChallenge(isAsked(state));
		if (endedWords(state)) {
			setEnded(state);
		} else if (state.state !== "idle") {
			setEnded(null);
		}
		if (news) {
			toast.info(news.title, { description: news.description });
		}
	}, [state]);
	return { close: () => setEnded(null), ended };
}

/**
 * The player's "Challenge now" request on every page (#1894): their place in
 * line, the server that changes for them, then the way there. After a refresh
 * it comes back by itself. A place in the server queue shows its own bar, and
 * a party's bar says how its wait goes (#2202).
 */
export function ChallengeBar() {
	const [remembered] = useState(wasChallenging);
	const party = useParty().data?.party ?? null;
	const ask =
		remembered || (party?.leading === true && party.play?.kind === "challenge");
	const { data: state } = useChallenge({ ask, poll: true });
	const { data: queue } = useServerQueue({ ask: false });
	const leave = useLeaveChallenge();
	const { close, ended } = useChallengeNews(state);
	if (isQueued(queue)) {
		return null;
	}
	if (state?.state === "ready" && state.match) {
		return (
			<ConnectBar
				key={state.match.id}
				label={LABEL}
				leave={leave}
				match={state.match}
			/>
		);
	}
	if (state && isAsked(state)) {
		return party ? null : <WaitingBar state={state} />;
	}
	return ended?.target ? (
		<EndedBar onClose={close} state={ended} target={ended.target} />
	) : null;
}
