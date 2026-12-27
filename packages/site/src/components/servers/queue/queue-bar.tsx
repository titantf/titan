"use client";

import type { ServerQueueState } from "@hype/contracts/server-queue";
import { useEffect, useRef, useState } from "react";

import { useServerNow } from "@/hooks/use-server-now";
import { toast } from "@/lib/toast";

import { useParty } from "../party/use-party";
import { BottomBar, ConnectBar, LeaveButton } from "./connect-bar";
import { clock, queueNews, waitingLine } from "./queue-model";
import { rememberQueue, wasQueued } from "./queue-storage";
import { useLeaveQueue, useServerQueue } from "./use-queue";

const LABEL = "Server queue";

function WaitingBar({ state }: { state: ServerQueueState }) {
	const now = useServerNow();
	const leave = useLeaveQueue();
	const waited = now - new Date(state.joinedAt ?? now).getTime();
	const party = state.party > 1 ? ` · party of ${state.party}` : "";
	return (
		<BottomBar
			actions={<LeaveButton leave={leave}>Leave queue</LeaveButton>}
			label={LABEL}
			line={`${waitingLine(state)}${party} · ${clock(waited)}`}
			title={`In the queue for ${state.title}`}
		/>
	);
}

/** Toasts for what the bar itself does not show (`queueNews`). */
function useQueueNews(state: ServerQueueState | undefined) {
	const before = useRef<ServerQueueState | undefined>(undefined);
	useEffect(() => {
		if (!state) {
			return;
		}
		const news = queueNews(before.current, state);
		before.current = state;
		rememberQueue(state);
		if (news) {
			toast.info(news.title, { description: news.description });
		}
	}, [state]);
}

/**
 * The player's place in the server queue on every page (#510): what they wait
 * for, then the server they go to. After a refresh it comes back by itself.
 * A party's own bar says how its wait goes (#2202).
 */
export function QueueBar() {
	const [remembered] = useState(wasQueued);
	const party = useParty().data?.party ?? null;
	const ask = remembered || Boolean(party?.play);
	const { data: state } = useServerQueue({ ask, poll: true });
	const leave = useLeaveQueue();
	useQueueNews(state);
	if (state?.state === "matched" && state.match) {
		return (
			<ConnectBar
				key={state.match.id}
				label={LABEL}
				leave={leave}
				match={state.match}
			/>
		);
	}
	return state?.state === "waiting" && !party ? (
		<WaitingBar state={state} />
	) : null;
}
