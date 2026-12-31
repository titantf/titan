"use client";

import {
	DEFENCE_ERRORS,
	type DefenceFinishInput,
	type DefenceFinishResult,
	type DefenceMode,
	type DefenceRunView,
} from "@hype/contracts/farm-defence";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { showPlayReward } from "@/components/arcade/play-reward";
import { ApiError, newIdempotencyKey } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import { sendWithLeft } from "../../send-with-left";
import { FARM_KEY } from "../use-farm";
import { DEFENCE_BOARD_KEY, startRun } from "./defence-api";
import { isSending, sendDefence, statusOf } from "./defence-send";
import { goalsText, raidText } from "./defence-text";
import { keepUnsent, readUnsent, type UnsentDefence } from "./defence-unsent";

/** A run that ended in this browser: what it did, and what the page counted. */
export interface FinishedDefence {
	/** Hits the barn could still take. */
	barn: number;
	body: DefenceFinishInput;
	destroyed: number;
	waves: number;
}

/** What became of a finished run on the server. */
export type SaveStatus =
	| { kind: "saving" }
	| { kind: "saved"; result: DefenceFinishResult }
	/** The server counted the run, but its answer was lost. */
	| { kind: "stored" }
	/** `kept`: the run waits in this browser and is sent again. */
	| { kept: boolean; kind: "unsaved"; why: string };

/** Why a run could not be started or saved, in the player's words. */
export function defenceFailure(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "The server could not be reached.";
	}
	switch (error.code) {
		case DEFENCE_ERRORS.dayClosed:
			return "That daily challenge has closed. Try again for today's.";
		case DEFENCE_ERRORS.expired:
			return "The run was open too long.";
		case DEFENCE_ERRORS.raidClosed:
			return "No robots attack your guild's row now.";
		case DEFENCE_ERRORS.raidElsewhere:
			return "You defended another row today. You can defend this one tomorrow.";
		case DEFENCE_ERRORS.rejected:
			return "The server's replay of the run did not match it.";
		default:
			break;
	}
	if (error.status === 401) {
		return "You were signed out.";
	}
	if (error.status === 429) {
		return "Too many runs in a minute. Wait a moment.";
	}
	return "The server had a problem.";
}

const unsentOf = (
	run: DefenceRunView,
	{ body }: FinishedDefence
): UnsentDefence => ({
	body,
	key: newIdempotencyKey(),
	runId: run.id,
	startedAt: run.startedAt,
});

/**
 * A run's life on the server: `open` asks for one, `close` sends its orders
 * for the server to play again, `leave` keeps them when the page closes in the
 * middle. A run the server did not answer for is sent again when the page
 * opens or the connection is back.
 */
export function useDefenceSave() {
	const queryClient = useQueryClient();
	const issued = useRef<DefenceRunView | null>(null);
	const [status, setStatus] = useState<SaveStatus | null>(null);

	const refresh = useCallback(() => {
		for (const queryKey of [DEFENCE_BOARD_KEY, FARM_KEY, ME_QUERY_KEY]) {
			queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
		}
	}, [queryClient]);

	/** Asks for a run; throws when the server gives none. */
	const open = useCallback(
		async (mode: DefenceMode, day: number): Promise<DefenceRunView> => {
			const run = await startRun(mode === "free" ? { mode } : { day, mode });
			issued.current = run;
			setStatus(null);
			return run;
		},
		[]
	);

	/** Sends what an earlier visit or a lost connection left behind. */
	const resend = useCallback(() => {
		const sendAgain = async (left: UnsentDefence) => {
			// The run may still be the one the result panel is about.
			const onPanel = () => issued.current?.id === left.runId;
			if (onPanel()) {
				setStatus({ kind: "saving" });
			}
			const sent = await sendDefence(left);
			if (onPanel()) {
				setStatus(statusOf(sent, defenceFailure));
				if (sent.kind === "saved") {
					showPlayReward(sent.result.play);
				}
			} else if (sent.kind === "saved") {
				const { result } = sent;
				toast.success(
					[
						`Your earlier run of ${countLabel(result.waves, "wave")} is saved.`,
						goalsText(result),
						raidText(result),
					]
						.filter(Boolean)
						.join(" ")
				);
			} else if (sent.kind === "refused") {
				toast.error(
					`Your earlier run was not saved. ${defenceFailure(sent.error)}`
				);
			}
			if (sent.kind === "saved" || sent.kind === "stored") {
				refresh();
			}
		};
		for (const left of readUnsent().filter((r) => !isSending(r.runId))) {
			sendAgain(left).catch(() => undefined);
		}
	}, [refresh]);

	const close = useCallback(
		async (finished: FinishedDefence) => {
			const run = issued.current;
			if (!run) {
				return;
			}
			const unsent = unsentOf(run, finished);
			const land = (next: SaveStatus) => {
				// An old run's answer never lands on a new run.
				if (issued.current === run) {
					setStatus(next);
				}
			};
			land({ kind: "saving" });
			keepUnsent(unsent);
			const sent = await sendWithLeft(() => sendDefence(unsent), resend);
			land(statusOf(sent, defenceFailure));
			if (sent.kind === "saved") {
				showPlayReward(sent.result.play);
			}
			if (sent.kind === "saved" || sent.kind === "stored") {
				refresh();
			}
		},
		[refresh, resend]
	);

	/** Keeps the run and tries to send it; the next visit sends it otherwise. */
	const leave = useCallback((finished: FinishedDefence) => {
		const run = issued.current;
		if (run) {
			const unsent = unsentOf(run, finished);
			keepUnsent(unsent);
			sendDefence(unsent).catch(() => undefined);
		}
	}, []);

	useEffect(() => {
		resend();
		window.addEventListener("online", resend);
		return () => window.removeEventListener("online", resend);
	}, [resend]);

	return { close, leave, open, status };
}
