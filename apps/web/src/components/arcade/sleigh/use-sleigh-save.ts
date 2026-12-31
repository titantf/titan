"use client";

import {
	SLEIGH_ERRORS,
	type SleighFinishResult,
	type SleighRunView,
	type SleighStartInput,
} from "@hype/contracts/sleigh";
import type { SleighMoves } from "@hype/contracts/sleigh-replay";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, newIdempotencyKey } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { toast } from "@/lib/toast";
import { sendWithLeft } from "../send-with-left";
import { SLEIGH_BOARD_KEY, startRun } from "./sleigh-api";
import { isSending, sendSleigh, statusOf } from "./sleigh-send";
import { keepUnsent, readUnsent, type UnsentSleigh } from "./sleigh-unsent";

/** A free run waits this long for the server's route, then flies one of its
 * own that is not saved. */
const START_WAIT_MS = 4000;

/** What became of a finished run on the server. */
export type SaveStatus =
	| { kind: "signed-out" }
	| { kind: "saving" }
	| { kind: "saved"; result: SleighFinishResult }
	/** The server counted the run, but its answer was lost. */
	| { kind: "stored" }
	/** `kept`: the run waits in this browser and is sent again. */
	| { kept?: boolean; kind: "unsaved"; why: string };

const REASONS: Readonly<Record<string, string>> = {
	[SLEIGH_ERRORS.dayClosed]:
		"That day's route has closed. Reload the page for today's.",
	[SLEIGH_ERRORS.expired]: "The run was open too long.",
	[SLEIGH_ERRORS.rejected]: "The server's replay of the run did not match it.",
	[SLEIGH_ERRORS.seasonClosed]: "The sleigh is back in the shed for the year.",
};

/** Why a run could not be saved, in the player's words. */
export function unsavedReason(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "The server could not be reached.";
	}
	const known = REASONS[error.code];
	if (known) {
		return known;
	}
	if (error.status === 401) {
		return "You were signed out.";
	}
	if (error.status === 429) {
		return "Too many runs in a minute. Wait a moment.";
	}
	return "The server could not save it.";
}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("timeout")), ms);
		work
			.then(resolve, reject)
			.finally(() => clearTimeout(timer))
			.catch(() => undefined);
	});
}

interface Issued {
	run: SleighRunView | null;
	why: string;
}

/**
 * A run's life on the server, signed in: `open` asks for one, `close` sends
 * the moves for the server to fly again. Either failing leaves the game
 * playable; the result then says the run was not saved and why. A finished run
 * the server did not answer for is sent again when the page opens or the
 * connection is back.
 */
export function useSleighSave(signedIn: boolean, onClosed: () => void) {
	const queryClient = useQueryClient();
	const issued = useRef<Promise<Issued> | null>(null);
	/** Counts runs, so an old run's answer never lands on a new one. */
	const count = useRef(0);
	/** The run the result panel is about, once it was sent. */
	const onPanel = useRef<string | null>(null);
	const [status, setStatus] = useState<SaveStatus | null>(null);
	const refreshBoard = useCallback(() => {
		queryClient
			.invalidateQueries({ queryKey: SLEIGH_BOARD_KEY })
			.catch(() => undefined);
	}, [queryClient]);

	/** Starts a run; resolves to it, or null when it is not on the server. */
	const open = useCallback(
		async (input: SleighStartInput): Promise<SleighRunView | null> => {
			count.current += 1;
			onPanel.current = null;
			setStatus(null);
			if (!signedIn) {
				issued.current = null;
				return null;
			}
			const asked = withDeadline(startRun(input), START_WAIT_MS).then(
				(run): Issued => ({ run, why: "" }),
				(error: unknown): Issued => {
					if (
						error instanceof ApiError &&
						error.code === SLEIGH_ERRORS.seasonClosed
					) {
						onClosed();
					}
					return { run: null, why: unsavedReason(error) };
				}
			);
			issued.current = asked;
			return (await asked).run;
		},
		[onClosed, signedIn]
	);

	/** Sends what an earlier visit or a lost connection left behind. */
	const resend = useCallback(() => {
		const sendAgain = async (left: UnsentSleigh) => {
			if (onPanel.current === left.runId) {
				setStatus({ kind: "saving" });
			}
			const sent = await sendSleigh(left);
			if (onPanel.current === left.runId) {
				setStatus(statusOf(sent, unsavedReason));
			} else if (sent.kind === "saved") {
				toast.success(
					`Your earlier run of ${formatNumberFull(sent.result.score)} points is saved.`
				);
			} else if (sent.kind === "refused") {
				toast.error(
					`Your earlier run was not saved. ${unsavedReason(sent.error)}`
				);
			}
			if (sent.kind === "saved" || sent.kind === "stored") {
				refreshBoard();
			}
		};
		for (const left of readUnsent().filter((f) => !isSending(f.runId))) {
			sendAgain(left).catch(() => undefined);
		}
	}, [refreshBoard]);

	/** Sends a finished run on the route of `seed` for the replay. */
	const close = useCallback(
		async (seed: number, moves: SleighMoves) => {
			const mine = count.current;
			const land = (next: SaveStatus) => {
				if (count.current === mine) {
					setStatus(next);
				}
			};
			if (!signedIn) {
				land({ kind: "signed-out" });
				return;
			}
			land({ kind: "saving" });
			const { run, why } = (await issued.current) ?? {
				run: null,
				why: "The run began before you were signed in.",
			};
			if (!run || run.seed !== seed) {
				land({
					kind: "unsaved",
					why: run ? "The server issued another route than this one." : why,
				});
				return;
			}
			const flown = {
				body: moves,
				key: newIdempotencyKey(),
				runId: run.id,
				startedAt: run.startedAt,
			};
			if (count.current === mine) {
				onPanel.current = run.id;
			}
			keepUnsent(flown);
			const sent = await sendWithLeft(() => sendSleigh(flown), resend);
			land(statusOf(sent, unsavedReason));
			if (sent.kind === "saved" || sent.kind === "stored") {
				refreshBoard();
			}
		},
		[refreshBoard, resend, signedIn]
	);

	useEffect(() => {
		if (!signedIn) {
			return;
		}
		resend();
		window.addEventListener("online", resend);
		return () => window.removeEventListener("online", resend);
	}, [resend, signedIn]);

	return { close, open, status };
}
