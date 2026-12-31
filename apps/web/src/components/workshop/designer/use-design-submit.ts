"use client";

import {
	IDEMPOTENCY_HEADER,
	newIdempotencyKey,
} from "@hype/contracts/idempotency";
import {
	AUDIO_UPLOAD_PATH,
	type DesignerKind,
} from "@hype/contracts/workshop-designer";
import type { WorkshopUploadResult } from "@hype/contracts/workshop-designs";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type RefObject, useRef, useState } from "react";
import { useLeaveWarning } from "@/hooks/use-leave-warning";
import { ApiError, api, parseApiResponse } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import type { RenderedCut } from "@/lib/audio/render";
import { attemptFor, type KeptAttempt } from "@/lib/kept-attempt";
import { toast } from "@/lib/toast";
import { errorMessage } from "../client";
import { type DesignState, designInput, itemNameOf } from "./designer-state";
import type { DrawnPictureHandle } from "./drawn-picture";
import type { SoundHandle } from "./sound-editor";
import {
	attemptPayload,
	createLastUpload,
	sendSubmission,
} from "./submit-attempt";

/** A 1.3 MB sound on a slow connection needs longer than a normal request. */
const UPLOAD_TIMEOUT_MS = 120_000;

export type SubmitStage = "cut" | "idle" | "picture" | "submit" | "upload";

/** Why submitting failed, in words: the server's reason when it gave one. */
function failureText(error: unknown): string {
	if (error instanceof ApiError) {
		return errorMessage(error);
	}
	if (error instanceof Error && error.name === "TimeoutError") {
		return "The upload took too long. Check your connection and try again.";
	}
	return error instanceof Error && error.message
		? error.message
		: errorMessage(error);
}

/** Send the cut WAV. A retry with the same file gets the same upload back. */
async function uploadSound(
	kind: DesignerKind,
	wav: Uint8Array<ArrayBuffer>
): Promise<WorkshopUploadResult> {
	const form = new FormData();
	form.set("kind", kind.id);
	form.set("file", new File([wav], "cut.wav", { type: "audio/wav" }));
	const res = await fetch(AUDIO_UPLOAD_PATH, {
		body: form,
		credentials: "include",
		headers: {
			Accept: "application/json",
			[IDEMPOTENCY_HEADER]: newIdempotencyKey(),
		},
		method: "POST",
		signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
	});
	return parseApiResponse<WorkshopUploadResult>(res);
}

const uploadGone = (error: unknown) =>
	error instanceof ApiError && error.code === "UPLOAD_NOT_AVAILABLE";

/** What the last step's form adds to the design. */
export interface SubmitText {
	description: string;
	placement?: unknown;
	tags: string[];
	thumbnail: string;
	title: string;
}

/**
 * Submits the design: cuts and uploads its sound, uploads the drawn card
 * picture when the player chose none, then sends it all. Pressing Submit
 * again after a failure is the same attempt: files that are up already are
 * not sent again, and an item that was saved after all is opened. `sent` is
 * the last attempt, which the form keeps with its draft.
 */
export function useDesignSubmit({
	drawn,
	kind,
	onSending,
	onSubmitted,
	sent,
	sound,
	state,
}: {
	drawn: RefObject<DrawnPictureHandle | null>;
	kind: DesignerKind;
	onSending: (attempt: KeptAttempt) => void;
	onSubmitted: () => void;
	sent: KeptAttempt | null;
	sound: RefObject<SoundHandle | null>;
	state: DesignState;
}) {
	const router = useRouter();
	const keys = useAttemptKeys();
	const [stage, setStage] = useState<SubmitStage>("idle");
	const [lastSound] = useState(() => createLastUpload<WorkshopUploadResult>());
	const busy = useRef(false);

	async function cutSound(): Promise<{
		cut: RenderedCut;
		upload: WorkshopUploadResult;
	}> {
		setStage("cut");
		const cut = await sound.current?.render();
		if (!cut) {
			throw new Error("Choose a sound file first.");
		}
		setStage("upload");
		const upload = await lastSound.send(kind.id, cut.wav, () =>
			uploadSound(kind, cut.wav)
		);
		return { cut, upload };
	}

	const submit = useMutation({
		mutationFn: async ({
			placement,
			thumbnail,
			title,
			...rest
		}: SubmitText) => {
			const made = kind.needs === "sound" ? await cutSound() : null;
			let picture = thumbnail.trim();
			if (!picture && drawn.current) {
				setStage("picture");
				picture = await drawn.current.upload(made?.cut.samples);
			}
			setStage("submit");
			const design = designInput(state, made?.upload.id ?? null);
			const itemName = itemNameOf(state, kind);
			// Another design is another attempt.
			const attempt = attemptFor(
				sent,
				attemptPayload(state, itemName, made?.upload ?? null)
			);
			onSending(attempt);
			return sendSubmission(
				keys,
				attempt.key,
				{
					...rest,
					creator: true,
					designer: design,
					itemName,
					itemRarity: state.quality,
					itemType: kind.itemType,
					...(placement ? { placement } : {}),
					thumbnail: picture,
					title: title.trim() || itemName,
					type: "Item",
				},
				(body, idempotencyKey) =>
					api.post<{ id: string }>("/api/workshop/submissions", body, {
						idempotencyKey,
					})
			);
		},
		onError: (error) => {
			if (uploadGone(error)) {
				lastSound.forget();
			}
			toast.error(failureText(error));
		},
		onSettled: () => {
			busy.current = false;
			setStage("idle");
		},
		onSuccess: ({ already, id }) => {
			onSubmitted();
			toast.success(
				already
					? "This was already submitted. Your first try went through."
					: "Submission created."
			);
			router.push(`/workshop/${id}`);
			router.refresh();
		},
	});
	useLeaveWarning(submit.isPending);

	return {
		pending: submit.isPending,
		stage,
		submit: (text: SubmitText) => {
			// Two presses before the button shows it is busy are one submission.
			// biome-ignore lint/suspicious/noUnnecessaryConditions: the first press sets it, the second one reads it
			if (!busy.current) {
				busy.current = true;
				submit.mutate(text);
			}
		},
	};
}
