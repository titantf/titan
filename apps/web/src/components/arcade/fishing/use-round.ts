"use client";

/**
 * One round at the pond: cast, wait, strike, reel in. The server knows what
 * bites and when; the page asks "is the float under?" and the answer comes when
 * it is.
 */
import type {
	FishingBiteResult,
	FishingCastResult,
	FishingReelResult,
	FishingState,
	FishingStrikeResult,
} from "@hype/contracts/fishing";
import type { ReelSetup } from "@hype/contracts/fishing-reel";
import { strikeWindow } from "@hype/contracts/fishing-rules";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { type ReplayOptions, withReplay } from "../fortune/fortune-replay";
import type { Miss } from "./fishing-text";

export type Phase =
	| { calm: boolean; kind: "bite" | "striking" | "waiting"; line: string }
	| { kind: "casting" | "idle" | "landing" | "out" }
	| { kind: "landed"; result: FishingReelResult }
	| { kind: "missed"; why: Miss }
	| { kind: "reeling"; line: string; setup: ReelSetup };

const ASK_AGAIN_MS = 600;
const ASK_TIMES = 20;
/** A second press this soon after the cast is a double press, not a strike. */
const CAST_REST_MS = 1000;
/** The end of a round stays on screen at least this long. */
const END_REST_MS = 700;

const codeOf = (error: unknown) =>
	error instanceof ApiError ? error.code : null;
const pause = (ms: number) =>
	new Promise<void>((resolve) => {
		window.setTimeout(resolve, ms);
	});

/** Waits for the float to go under, over dropped connections and restarts. */
async function floatUnder(
	line: string,
	signal: AbortSignal,
	left = ASK_TIMES
): Promise<void> {
	try {
		const { bite } = await api.get<FishingBiteResult>(
			"/api/fishing/bite",
			{ line },
			{ signal }
		);
		if (bite) {
			return;
		}
	} catch (error) {
		const refused = error instanceof ApiError && error.status < 500;
		if (signal.aborted || refused || left <= 1) {
			throw error;
		}
	}
	await pause(ASK_AGAIN_MS);
	signal.throwIfAborted();
	return floatUnder(line, signal, left - 1);
}

/**
 * Sends the fight, and again while the server is restarting or busy. Every try
 * has the same key, so it can not pay twice.
 */
export const sendFight = (
	body: { line: string; toggles: number[] },
	options?: ReplayOptions
): Promise<FishingReelResult> =>
	withReplay(
		(idempotencyKey) =>
			api.post<FishingReelResult>("/api/fishing/reel", body, {
				idempotencyKey,
			}),
		options
	);

/**
 * Strikes, and again while no answer comes. Only the answer has the fight in
 * it, and the server judges the first strike that reached it.
 */
export const sendStrike = (
	line: string,
	options?: ReplayOptions
): Promise<FishingStrikeResult> =>
	withReplay(
		(idempotencyKey) =>
			api.post<FishingStrikeResult>(
				"/api/fishing/strike",
				{ line },
				{ idempotencyKey }
			),
		options
	);

/**
 * Casts, and again while no answer comes. The same key gets the line that is
 * out already, so a lost answer does not leave it in the water unseen.
 */
export const sendCast = (
	body: { calm: boolean; cut: boolean },
	options?: ReplayOptions
): Promise<FishingCastResult> =>
	withReplay(
		(idempotencyKey) =>
			api.post<FishingCastResult>("/api/fishing/cast", body, {
				idempotencyKey,
			}),
		options
	);

function firstPhase({ line }: FishingState): Phase {
	if (!line) {
		return { kind: "idle" };
	}
	return line.stage === "waiting"
		? { calm: line.calm, kind: "waiting", line: line.id }
		: { kind: "out" };
}

export function useRound({
	initial,
	onLanded,
	refresh,
}: {
	initial: FishingState;
	onLanded: (result: FishingReelResult) => void;
	/** Reads the pond again after an answer that never came. */
	refresh: () => void;
}) {
	const [phase, setPhase] = useState(() => firstPhase(initial));
	/** Presses before this moment do nothing. */
	const restUntil = useRef(0);

	const end = useCallback((next: Phase) => {
		restUntil.current = Date.now() + END_REST_MS;
		setPhase(next);
	}, []);
	const failed = useCallback(
		(error: unknown) => {
			const code = codeOf(error);
			if (code === "FISHING_LINE_OUT") {
				end({ kind: "out" });
				return;
			}
			if (code === "FISHING_NO_LINE") {
				end({ kind: "missed", why: "lost" });
				return;
			}
			toast.error(
				error instanceof ApiError
					? error.message
					: "The pond did not answer. Try again."
			);
			end({ kind: "idle" });
			refresh();
		},
		[end, refresh]
	);

	useEffect(() => {
		if (phase.kind !== "waiting") {
			return;
		}
		const stop = new AbortController();
		floatUnder(phase.line, stop.signal).then(
			() => {
				if (!stop.signal.aborted) {
					setPhase({ ...phase, kind: "bite" });
				}
			},
			(error) => {
				if (!stop.signal.aborted) {
					failed(error);
				}
			}
		);
		return () => stop.abort();
	}, [failed, phase]);

	// Nobody struck: the bait is gone and the float comes up again.
	useEffect(() => {
		if (phase.kind !== "bite") {
			return;
		}
		const timer = window.setTimeout(
			() => end({ kind: "missed", why: "late" }),
			strikeWindow(phase.calm)
		);
		return () => window.clearTimeout(timer);
	}, [end, phase]);

	const cast = (calm: boolean) => {
		if (Date.now() < restUntil.current) {
			return;
		}
		const cut = phase.kind === "out";
		setPhase({ kind: "casting" });
		sendCast({ calm, cut })
			.then((line) => {
				restUntil.current = Date.now() + CAST_REST_MS;
				setPhase({ calm: line.calm, kind: "waiting", line: line.line });
			})
			.catch(failed);
	};

	const strike = () => {
		if (phase.kind !== "bite" && phase.kind !== "waiting") {
			return;
		}
		if (phase.kind === "waiting" && Date.now() < restUntil.current) {
			return;
		}
		const { calm, line } = phase;
		setPhase({ calm, kind: "striking", line });
		sendStrike(line)
			.then(({ reel, result }) => {
				if (reel) {
					setPhase({ kind: "reeling", line, setup: reel });
					return;
				}
				end({ kind: "missed", why: result === "early" ? "early" : "late" });
			})
			.catch(failed);
	};

	const land = (toggles: number[]) => {
		if (phase.kind !== "reeling") {
			return;
		}
		setPhase({ kind: "landing" });
		sendFight({ line: phase.line, toggles })
			.then((result) => {
				onLanded(result);
				end(
					result.end === "landed"
						? { kind: "landed", result }
						: { kind: "missed", why: result.end }
				);
			})
			.catch(failed);
	};

	return { cast, land, phase, strike };
}
