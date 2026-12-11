"use client";

import type {
	StaffItemSaveInput,
	StaffItemSaveResult,
} from "@hype/contracts/staff-items";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { confirmationOf, saveItem } from "./items-api";
import type { ReviewAnswer, ReviewCopies } from "./review-dialog";
import type { ItemForm } from "./use-item-form";

/** The review step while it is open: the server's last answer and what it asked for. */
export interface ReviewState {
	/** New per opening, so the dialog mounts fresh for every attempt. */
	attempt: number;
	forced: { free: boolean; owned: boolean };
	notice: string | null;
}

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
 * turned into ticks the review then asks for.
 */
export function useItemSave({
	id,
	form,
	copies,
	submissionId,
	onSaved,
}: {
	/** The item being edited, or null for a new one. */
	id: string | null;
	form: ItemForm;
	copies: ReviewCopies | null;
	/** Workshop submission a new item is made from. */
	submissionId: string | null;
	onSaved: (result: StaffItemSaveResult) => void;
}) {
	const creating = id === null;
	const [review, setReview] = useState<ReviewState | null>(null);
	/** Open the review (a fresh mount) or update the open one. */
	const open = (forced: ReviewState["forced"], notice: string | null) =>
		setReview((current) => ({
			attempt: current ? current.attempt : Date.now(),
			forced,
			notice,
		}));
	const save = useMutation({
		mutationFn: (answer: ReviewAnswer | null) => {
			const body: StaffItemSaveInput = { ...form.saveBody() };
			if (answer) {
				body.reason = answer.reason || undefined;
				body.confirmFree = answer.confirmFree || undefined;
				body.confirmOwned = answer.confirmOwned || undefined;
				if (submissionId) {
					body.acceptSubmission = answer.acceptSubmission || undefined;
				}
			}
			if (creating && submissionId) {
				body.submissionId = submissionId;
			}
			return saveItem(id, body);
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
			if (review) {
				setReview({ ...review, notice });
			} else {
				toast.error(notice);
			}
		},
		onSuccess: (result) => {
			setReview(null);
			onSaved(result);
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
