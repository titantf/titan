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
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation } from "@tanstack/react-query";
import { GemIcon, TriangleAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type RefObject, useId, useState } from "react";
import { Num } from "@/components/core/num";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { moveFocus } from "@/lib/a11y";
import { ApiError, api, parseApiResponse } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { errorMessage, TagsInput } from "../client";
import {
	type DesignState,
	designInput,
	EDITOR_ID,
	itemNameOf,
} from "./designer-state";
import type { SoundHandle } from "./sound-editor";

/** Gems a player must hold to submit (checked by the server, never spent). */
const GEMS_REQUIRED = 10;
/** A 1.3 MB sound on a slow connection needs longer than a normal request. */
const UPLOAD_TIMEOUT_MS = 120_000;
type Stage = "cut" | "idle" | "submit" | "upload";

const STAGE_LABEL: Record<Exclude<Stage, "idle">, string> = {
	cut: "Cutting the sound",
	submit: "Submitting",
	upload: "Uploading the sound",
};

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

/**
 * The last step: what the workshop page of the item says, then submit. For
 * a sound, the cut is uploaded as part of submitting.
 */
export function SubmitStep({
	kind,
	problem,
	sound,
	state,
}: {
	kind: DesignerKind;
	/** What is still missing in the design, or null. */
	problem: string | null;
	sound: RefObject<SoundHandle | null>;
	state: DesignState;
}) {
	const router = useRouter();
	const { data: me, isLoading } = useMe();
	const ids = { thumb: useId(), title: useId() };
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [tags, setTags] = useState<string[]>([]);
	const [thumbnail, setThumbnail] = useState("");
	const [stage, setStage] = useState<Stage>("idle");
	const [tried, setTried] = useState(false);
	const errors = useFormErrors();
	const itemName = itemNameOf(state, kind);

	const submit = useMutation({
		mutationFn: async () => {
			let uploadId: string | null = null;
			if (kind.needs === "sound") {
				setStage("cut");
				const cut = await sound.current?.render();
				if (!cut) {
					throw new Error("Choose a sound file first.");
				}
				setStage("upload");
				uploadId = (await uploadSound(kind, cut.wav)).id;
			}
			setStage("submit");
			return api.post<{ id: string }>("/api/workshop/submissions", {
				creator: true,
				description,
				designer: designInput(state, uploadId),
				itemName,
				itemRarity: state.quality,
				itemType: kind.itemType,
				tags,
				thumbnail: thumbnail.trim(),
				title: title.trim() || itemName,
				type: "Item",
			});
		},
		onError: (error) => toast.error(failureText(error)),
		onSettled: () => setStage("idle"),
		onSuccess: (data) => {
			toast.success("Submission created.");
			router.push(`/workshop/${data.id}`);
			router.refresh();
		},
	});

	if (isLoading) {
		return <Skeleton className="h-64 w-full rounded-xl" />;
	}
	if (!me) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint p-4">
				<div className="space-y-1">
					<p className="font-medium text-sm">Sign in to submit</p>
					<p className="max-w-prose text-muted-foreground text-sm">
						You can design and download without an account. Submitting to the
						workshop needs your Steam sign-in.
					</p>
				</div>
				<SteamSignInButton label="Sign in with Steam" size="default" />
			</div>
		);
	}
	const gems = me.balances.gems ?? 0;
	if (gems < GEMS_REQUIRED) {
		return (
			<div className="flex flex-col items-center gap-2 rounded-xl bg-tint px-4 py-8 text-center">
				<GemIcon aria-hidden className="size-8 text-muted-foreground" />
				<p className="font-medium">No Gems</p>
				<p className="text-muted-foreground text-sm">
					You need {GEMS_REQUIRED} gems to submit a workshop item.
				</p>
				<p className="text-muted-foreground text-xs">
					You have <Num value={gems} />. The gems are not spent: you only need
					to hold them. You can still download what you made.
				</p>
			</div>
		);
	}

	const pending = submit.isPending;
	return (
		<form
			className="grid gap-5"
			noValidate
			onSubmit={errors.onSubmit(() => {
				setTried(true);
				if (problem) {
					moveFocus(`#${EDITOR_ID}`);
					return;
				}
				submit.mutate();
			})}
		>
			<div className="grid gap-5 lg:grid-cols-2">
				<div className="grid content-start gap-5">
					<div className="grid gap-2">
						<Label htmlFor={ids.title}>Title</Label>
						<Input
							id={ids.title}
							maxLength={200}
							onChange={(event) => setTitle(event.target.value)}
							placeholder={itemName || "What is it called?"}
							value={title}
						/>
						<p className="text-muted-foreground text-xs">
							Left empty, the item's name is used.
						</p>
					</div>
					<div className="grid gap-2">
						<Label htmlFor={ids.thumb}>Thumbnail URL</Label>
						<Input
							id={ids.thumb}
							onChange={(event) => {
								setThumbnail(event.target.value);
								errors.clear(ids.thumb);
							}}
							placeholder="https://…"
							type="url"
							value={thumbnail}
							{...errors.invalid(ids.thumb)}
						/>
						{errors.error(ids.thumb)}
						<p className="text-muted-foreground text-xs">
							Optional. A square picture, ideally 200×200.
						</p>
					</div>
					<div className="grid gap-2">
						<span className="font-medium text-sm">Tags</span>
						<TagsInput onChange={setTags} value={tags} />
					</div>
				</div>
				<div className="grid content-start gap-2">
					<span className="font-medium text-sm">Description</span>
					<MarkdownEditor
						aria-label="Description"
						onChange={setDescription}
						value={description}
					/>
				</div>
			</div>

			<div className="flex flex-col items-end gap-2">
				{tried && problem ? (
					<p
						className="flex items-center gap-1.5 text-destructive text-sm"
						role="alert"
					>
						<TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
						Finish the design first. {problem}
					</p>
				) : null}
				<p className="text-muted-foreground text-xs" role="status">
					{stage === "idle"
						? `You need ${GEMS_REQUIRED} gems to submit. They are not spent.`
						: `${STAGE_LABEL[stage]}…`}
				</p>
				<Button disabled={pending} type="submit">
					{`Submit (${formatNumber(GEMS_REQUIRED)} / ${formatNumber(gems)} gems)`}
				</Button>
			</div>
		</form>
	);
}
