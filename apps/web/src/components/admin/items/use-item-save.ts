"use client";

import type {
	StaffItemSaveInput,
	StaffItemSaveResult,
} from "@hype/contracts/staff-items";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { storedMeanwhile } from "./item-conflict";
import { confirmationOf, itemKey, proposeItem, saveItem } from "./items-api";
import type { ReviewAnswer, ReviewCopies } from "./review-dialog";
import type { ItemForm } from "./use-item-form";

/** The review step while it is open: the server's last answer and what it asked for. */
export interface ReviewState {
	/** New per opening, so the dialog mounts fresh for every attempt. */
	attempt: number;
	forced: { free: boolean; owned: boolean };
	notice: string | null;
}

type Saved = StaffItemSaveResult | { reviewId: string };

/**
 * Whether a save goes through the review step first: always for a new item
 * (it needs a reason), and for an edit that needs a reason or a confirmation.
 */
export function saveNeedsReview(
	form: Pick<ItemForm, "needsFreeConfirm" | "needsReason" | "touchesOwned">,
	creating: boolean,
	copies: ReviewCopies | null
): boolean {
	return (
		creating ||
		form.needsReason ||
		form.needsFreeConfirm ||
		(form.touchesOwned && (copies?.copies ?? 0) > 0)
	);
}

/**
 * Saving the Item Editor: the request body from the form plus the review
 * answers, the review step's state, and the server's 409 confirmations
 * turned into ticks the review then asks for. The item of a submission that
 * waits for staff is not saved: it goes to the staff vote.
 */
export function useItemSave({
	id,
	form,
	copies,
	submission,
	onProposed,
	onSaved,
}: {
	/** The item being edited, or null for a new one. */
	id: string | null;
	form: ItemForm;
	copies: ReviewCopies | null;
	/** Workshop submission a new item is made from. */
	submission: { id: string; result: string } | null;
	/** It went to this staff vote. */
	onProposed: (reviewId: string) => void;
	onSaved: (result: StaffItemSaveResult) => void;
}) {
	const creating = id === null;
	const queryClient = useQueryClient();
	const [review, setReview] = useState<ReviewState | null>(null);
	/** Open the review (a fresh mount) or update the open one. */
	const open = (forced: ReviewState["forced"], notice: string | null) =>
		setReview((current) => ({
			attempt: current ? current.attempt : Date.now(),
			forced,
			notice,
		}));
	const save = useMutation({
		mutationFn: async (answer: ReviewAnswer | null): Promise<Saved> => {
			const body: StaffItemSaveInput = { ...form.saveBody() };
			if (answer) {
				body.reason = answer.reason || undefined;
				body.confirmFree = answer.confirmFree || undefined;
				body.confirmOwned = answer.confirmOwned || undefined;
			}
			if (creating && submission?.result === "pending") {
				return await proposeItem(submission.id, body);
			}
			if (creating && submission) {
				body.submissionId = submission.id;
			}
			return await saveItem(id, body);
		},
		onError: (error) => {
			const confirmation = confirmationOf(error);
			const notice = errorMessage(error, "Could not save the item");
			if (confirmation) {
				// The server wants a tick the form did not expect: ask for it.
				open(
					{
						free:
							(review?.forced.free ?? false) ||
							confirmation.code === "ITEM_CONFIRM_FREE",
						owned:
							(review?.forced.owned ?? false) ||
							confirmation.code === "ITEM_CONFIRM_OWNED",
					},
					notice
				);
				return;
			}
			const stored = storedMeanwhile(error);
			if (stored && id) {
				// Somebody else was faster: show their value, keep what was typed.
				form.rebase(stored);
				queryClient.invalidateQueries({ queryKey: itemKey(id) });
			}
			if (review) {
				setReview({ ...review, notice });
			} else {
				toast.error(notice);
			}
		},
		onSuccess: (result) => {
			setReview(null);
			if ("reviewId" in result) {
				onProposed(result.reviewId);
			} else {
				onSaved(result);
			}
		},
	});

	/** The Save button: straight to the server, or through the review step. */
	const start = () => {
		if (saveNeedsReview(form, creating, copies)) {
			open({ free: false, owned: false }, null);
			return;
		}
		save.mutate(null);
	};

	const confirm = (answer: ReviewAnswer) => {
		setReview((current) => (current ? { ...current, notice: null } : current));
		save.mutate(answer);
	};

	return {
		busy: save.isPending,
		closeReview: () => setReview(null),
		confirm,
		review,
		start,
	};
}
