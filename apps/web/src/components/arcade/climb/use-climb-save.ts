"use client";

import {
	CLIMB_ERRORS,
	type ClimbClass,
	type ClimbFinishResult,
	type ClimbRunView,
} from "@hype/contracts/climb";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, newIdempotencyKey } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { sendWithLeft } from "../send-with-left";
import { CLIMB_BOARD_KEY, startRun } from "./climb-api";
import { isSending, sendClimb, statusOf } from "./climb-send";
import { keepUnsent, readUnsent, type UnsentClimb } from "./climb-unsent";
import type { Finished, Mode } from "./use-climb";

/** How long a climb waits for the server's tower before it starts on its
 * own (and is not saved). */
const START_WAIT_MS = 4000;

/** What became of a finished climb on the server. */
export type SaveStatus =
	| { kind: "signed-out" }
	| { kind: "saving" }
	| { kind: "saved"; result: ClimbFinishResult }
	/** The server counted the run, but its answer was lost. */
	| { kind: "stored" }
	/** `kept`: the run waits in this browser and is sent again. */
	| { kept?: boolean; kind: "unsaved"; why: string };

/** Why a run could not be saved, in the player's words. */
export function unsavedReason(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "The server could not be reached.";
	}
	switch (error.code) {
		case CLIMB_ERRORS.dayClosed:
			return "That daily tower has closed. Reload the page for today's.";
		case CLIMB_ERRORS.expired:
			return "The run was open too long.";
		case CLIMB_ERRORS.rejected:
			return "The server's replay of the climb did not match it.";
		default:
			break;
	}
	if (error.status === 401) {
		return "You were signed out.";
	}
	if (error.status === 429) {
		return "Too many climbs in a minute. Wait a moment.";
	}
	return "The server could not save it.";
}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("timeout")), ms);
		work.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				clearTimeout(timer);
				reject(error);
			}
		);
	});
}

interface Issued {
	run: ClimbRunView | null;
	why: string;
}

/**
 * A climb's life on the server, signed in: `open` asks for a run (the
 * day's tower or a fresh one), `close` sends the steps for the server to
 * replay. Either failing leaves the climb playable; the Over panel then
 * says the run was not saved and why. A finished climb the server did not
 * answer for is sent again when the page opens or the connection is back.
 */
export function useClimbSave(signedIn: boolean) {
	const queryClient = useQueryClient();
	const issued = useRef<Promise<Issued> | null>(null);
	/** Counts climbs, so an old climb's answer never lands on a new one. */
	const climb = useRef(0);
	/** The run the Over panel is about, once it was sent. */
	const onPanel = useRef<string | null>(null);
	const [status, setStatus] = useState<SaveStatus | null>(null);
	const refreshBoard = useCallback(() => {
		queryClient
			.invalidateQueries({ queryKey: CLIMB_BOARD_KEY })
			.catch(() => undefined);
	}, [queryClient]);

	/** Starts a run; resolves to it, or null when it is not on the server. */
	const open = useCallback(
		async (mode: Mode, day: number): Promise<ClimbRunView | null> => {
			climb.current += 1;
			onPanel.current = null;
			setStatus(null);
			if (!signedIn) {
				issued.current = null;
				return null;
			}
			const asked = withDeadline(
				startRun(mode === "daily" ? { day, mode } : { mode }),
				START_WAIT_MS
			).then(
				(run): Issued => ({ run, why: "" }),
				(error: unknown): Issued => ({ run: null, why: unsavedReason(error) })
			);
			issued.current = asked;
			return (await asked).run;
		},
		[signedIn]
	);

	/** Sends what an earlier visit or a lost connection left behind. */
	const resend = useCallback(() => {
		const sendAgain = async (left: UnsentClimb) => {
			if (onPanel.current === left.runId) {
				setStatus({ kind: "saving" });
			}
			const sent = await sendClimb(left);
			if (onPanel.current === left.runId) {
				setStatus(statusOf(sent, unsavedReason));
			} else if (sent.kind === "saved") {
				toast.success(
					`Your earlier climb to floor ${sent.result.floor} is saved.`
				);
			} else if (sent.kind === "refused") {
				toast.error(
					`Your earlier climb was not saved. ${unsavedReason(sent.error)}`
				);
			}
			if (sent.kind === "saved" || sent.kind === "stored") {
				refreshBoard();
			}
		};
		for (const left of readUnsent().filter((c) => !isSending(c.runId))) {
			sendAgain(left).catch(() => undefined);
		}
	}, [refreshBoard]);

	/** Sends a finished climb on the tower of `seed` for the replay. */
	const close = useCallback(
		async (cls: ClimbClass, seed: number, finished: Finished) => {
			const mine = climb.current;
			const land = (next: SaveStatus) => {
				if (climb.current === mine) {
					setStatus(next);
				}
			};
			if (!signedIn) {
				land({ kind: "signed-out" });
				return;
			}
			if (!issued.current) {
				land({
					kind: "unsaved",
					why: "The climb began before you were signed in.",
				});
				return;
			}
			land({ kind: "saving" });
			const { run, why } = await issued.current;
			if (!run) {
				land({ kind: "unsaved", why });
				return;
			}
			if (run.seed !== seed) {
				land({
					kind: "unsaved",
					why: "The server issued another tower than the one climbed.",
				});
				return;
			}
			const climbed = {
				body: { cls, steps: finished.steps },
				key: newIdempotencyKey(),
				runId: run.id,
				startedAt: run.startedAt,
			};
			if (climb.current === mine) {
				onPanel.current = run.id;
			}
			keepUnsent(climbed);
			const sent = await sendWithLeft(() => sendClimb(climbed), resend);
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
