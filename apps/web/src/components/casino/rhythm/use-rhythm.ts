"use client";

import type {
	FinishRhythmInput,
	RhythmDetail,
	RhythmFinished,
	RhythmSong,
	RhythmView,
	StartRhythmInput,
} from "@hype/contracts/rhythm";
import type { RhythmPress } from "@hype/contracts/rhythm-rules";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInvalidateMe } from "@/hooks/use-me";
import {
	api,
	errorMessage,
	isUnauthorized,
	outcomeUncertain,
} from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";
import { forgetRound, keepRound } from "./rhythm-keep";
import { sendResult } from "./rhythm-send";

const PATH = "/api/casino/rhythm";
/** Everything of the game; `history` and the hit lists sit under it. */
export const RHYTHM_KEY = ["rhythm"] as const;
const VIEW_KEY = [...RHYTHM_KEY, "view"] as const;

/**
 * The answer with the time it came in on this page's own clock
 * (`performance.now()`), so the round's clock can go on from it.
 */
export interface SeenView extends RhythmView {
	seenAt: number;
}

const seen = (view: RhythmView): SeenView => ({
	...view,
	seenAt: performance.now(),
});

const showError = (error: unknown) => {
	if (isUnauthorized(error)) {
		toastSignedOut();
	} else {
		toast.error(errorMessage(error));
	}
};

/** The first answer is from the server: its round clock is old, so not shown. */
export const useRhythm = (initial: RhythmView | null) =>
	useQuery({
		placeholderData: initial
			? { ...initial, open: null, seenAt: 0 }
			: undefined,
		queryFn: async () => seen(await api.get<RhythmView>(PATH)),
		queryKey: VIEW_KEY,
		retry: false,
	});

/** One Idempotency-Key per start: sending it again never pays twice. */
export function useStartRound() {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	return useMutation({
		meta: { refreshed: true },
		mutationFn: async (body: StartRhythmInput) =>
			seen(
				await api.post<RhythmView>(`${PATH}/rounds`, body, {
					idempotencyKey: attempt.keyFor(body),
				})
			),
		onError: (error) => {
			attempt.settle(error);
			showError(error);
			// A round that was opened after all, here or in another window.
			queryClient.invalidateQueries({ queryKey: VIEW_KEY });
			invalidateMe();
		},
		onSuccess: (view) => {
			attempt.reset();
			if (view.open) {
				keepRound(view.open.id);
			}
			queryClient.setQueryData(VIEW_KEY, view);
			invalidateMe();
		},
	});
}

/** New notes that cost and pay nothing. */
export const usePractice = (onSong: (song: RhythmSong) => void) =>
	useMutation({
		meta: { refreshed: true },
		mutationFn: () => api.get<RhythmSong>(`${PATH}/practice`),
		onError: showError,
		onSuccess: onSong,
	});

export interface RoundEnd {
	id: string;
	presses: RhythmPress[];
}

/** Sends the presses of a round once; the server scores and pays. */
export function useFinishRound(onDone: (done: RhythmFinished | null) => void) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();

	const send = (id: string, body: FinishRhythmInput): Promise<RhythmFinished> =>
		sendResult(async () => {
			try {
				return await api.post<RhythmFinished>(
					`${PATH}/rounds/${id}/presses`,
					body,
					{ idempotencyKey: attempt.keyFor({ body, id }) }
				);
			} catch (error) {
				attempt.settle(error);
				throw error;
			}
		});

	/** Another window was first, or the answer got lost: show what counted. */
	const finish = async ({ id, presses }: RoundEnd): Promise<RhythmFinished> => {
		try {
			return await send(id, { presses });
		} catch (error) {
			const kept = await api
				.get<RhythmDetail>(`${PATH}/rounds/${id}`)
				.catch(() => null);
			if (!kept) {
				throw error;
			}
			const view = await api.get<RhythmView>(PATH);
			return { paying: view.paying, round: kept.round };
		}
	};

	return useMutation({
		meta: { refreshed: true },
		mutationFn: finish,
		onError: (error) => {
			if (outcomeUncertain(error)) {
				toast.error(
					"The server did not answer in time, so the round may be lost. Your history shows what it paid."
				);
			} else {
				showError(error);
			}
			onDone(null);
		},
		onSettled: () => {
			attempt.reset();
			forgetRound();
			invalidateMe();
			queryClient.invalidateQueries({ queryKey: [...RHYTHM_KEY, "history"] });
		},
		onSuccess: (done) => {
			queryClient.setQueryData(
				VIEW_KEY,
				seen({ open: null, paying: done.paying })
			);
			onDone(done);
		},
	});
}

/** One round with its hit list, of the viewer or, for staff, of anybody. */
export const useRoundDetail = (id: string, staff: boolean) =>
	useQuery({
		queryFn: () =>
			api.get<RhythmDetail>(`${PATH}/${staff ? "review" : "rounds"}/${id}`),
		queryKey: [...RHYTHM_KEY, "round", id, staff],
		staleTime: Number.POSITIVE_INFINITY,
	});
