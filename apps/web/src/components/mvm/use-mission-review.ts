"use client";

// A saved mission's way to the Workshop (titantf/titan#1490, #1531): its
// newest state, what the form starts from, the send, and taking it back.
import {
	type MissionSubmission,
	type MissionSubmissionState,
	missionSubmissionPath,
} from "@hype/contracts/mission-submissions";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { getMission } from "@/lib/tf2/missions";
import { toast } from "@/lib/toast";

import {
	fixesOf,
	sendErrorText,
	takeBackErrorText,
} from "./mission-review-text";
import {
	entryValues,
	firstValues,
	type SubmitValues,
	submitBody,
} from "./mission-submit-state";

const REVIEW_KEY = ["tf2", "mission-review"] as const;
const stateKey = (slug: string | null) => [...REVIEW_KEY, slug] as const;

const loadState = (slug: string) =>
	api.get<MissionSubmissionState>(missionSubmissionPath(slug));

/** The state of the viewer's own saved mission; no slug while it has none. */
export function useMissionReview(slug: string | null) {
	const client = useQueryClient();
	const state = useQuery({
		enabled: slug !== null,
		queryFn: () => loadState(slug ?? ""),
		queryKey: stateKey(slug),
	});
	const takeBack = useMutation({
		mutationFn: (from: string) =>
			api.delete<unknown>(missionSubmissionPath(from)),
		onError: (error) => {
			toast.error(takeBackErrorText(error));
			return client.invalidateQueries({ queryKey: REVIEW_KEY });
		},
		onSuccess: async () => {
			await client.invalidateQueries({ queryKey: REVIEW_KEY });
			toast.success("Taken back. Staff no longer review it.");
		},
	});
	return { state, takeBack };
}

export interface SubmitStart extends MissionSubmissionState {
	values: SubmitValues;
}

/**
 * The checks of the mission and what the form starts from. It is read anew
 * each time the form opens: the mission may have changed since.
 */
export const useSubmitStart = (slug: string) =>
	useQuery({
		gcTime: 0,
		queryFn: async (): Promise<SubmitStart> => {
			const state = await loadState(slug);
			const values = state.entry
				? entryValues(state.entry)
				: firstValues((await getMission(slug)).name);
			return { ...state, values };
		},
		queryKey: [...stateKey(slug), "form"],
	});

export function useSendMission(
	slug: string,
	onSent: (submission: MissionSubmission) => void
) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (values: SubmitValues) =>
			api.post<MissionSubmission>(
				missionSubmissionPath(slug),
				submitBody(values)
			),
		onError: (error) => {
			// The list of fixes shows above the form, so it needs no toast.
			if (fixesOf(error).length === 0) {
				toast.error(sendErrorText(error));
			}
			return client.invalidateQueries({ queryKey: REVIEW_KEY });
		},
		onSuccess: async (submission) => {
			toast.success("Sent in. Staff review it next.");
			onSent(submission);
			await Promise.all([
				client.invalidateQueries({ queryKey: REVIEW_KEY }),
				client.invalidateQueries({ queryKey: ["workshop"] }),
			]);
		},
	});
}
