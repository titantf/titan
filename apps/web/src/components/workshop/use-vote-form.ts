"use client";

import { useState } from "react";

import { useKeptDraft } from "@/hooks/use-session-draft";
import { ApiError, attemptFinished, newIdempotencyKey } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";

import type { VoteDetail } from "./types";
import {
	initialVoteForm,
	keptVoteForm,
	type VoteFormState,
	voteVersion,
} from "./vote-form-state";

/** The server got this attempt before, with other words in the form. */
export const sentBefore = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED";

/**
 * The fields of a new or edited vote, kept in this tab until it is sent: they
 * are back after a refresh, Back and signing in again.
 */
export function useVoteForm({
	hasResponses,
	initial,
	userId,
	zone,
}: {
	hasResponses: boolean;
	initial?: VoteDetail;
	userId: string | undefined;
	zone: string;
}) {
	const [form, setForm] = useState(() => initialVoteForm(zone, initial));
	const [version] = useState(() => voteVersion(form, initial));
	// One key per attempt, kept with the draft: sending again without an answer
	// replays the first creation instead of spending a second voting ticket.
	const [attemptKey, setAttemptKey] = useState(newIdempotencyKey);
	const clearDraft = useKeptDraft(
		draftKey(
			"vote-draft",
			userId,
			initial ? `${initial.vote.id}:${version}` : ""
		),
		{ attemptKey, form },
		(kept) => {
			setAttemptKey(kept.attemptKey);
			setForm(keptVoteForm(kept.form, form, Boolean(initial) && hasResponses));
		}
	);
	return {
		attemptKey,
		clearDraft,
		form,
		/** A key for one more vote, also when an earlier one may exist. */
		nextAttempt: (): string => {
			const key = newIdempotencyKey();
			setAttemptKey(key);
			return key;
		},
		/**
		 * After a refusal the same key can never succeed any more. A vote that was
		 * sent before keeps it: a new key would spend a second voting ticket.
		 */
		renewAttempt: (error: unknown) => {
			if (attemptFinished(error) && !sentBefore(error)) {
				setAttemptKey(newIdempotencyKey());
			}
		},
		set: (part: Partial<VoteFormState>) =>
			setForm((now) => ({ ...now, ...part })),
	};
}
