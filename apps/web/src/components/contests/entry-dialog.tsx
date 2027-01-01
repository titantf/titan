"use client";

import {
	CONTEST_LIMITS,
	CONTEST_PICTURE,
	contestPictureProblem,
} from "@hype/contracts/art-contests";
import type {
	ContestDetail,
	ContestEntryBody,
	MyContestEntry,
} from "@hype/contracts/art-contests-schemas";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { PictureUploadButton } from "@/components/core/picture-upload-button";
import { useFormErrors } from "@/hooks/use-form-errors";
import { usePictureUpload } from "@/hooks/use-picture-upload";
import { api, errorMessage } from "@/lib/api-client";
import { mediaUploadStatusQuery, removeUpload } from "@/lib/media-upload";
import { toast } from "@/lib/toast";

import { contestKey, contestPath } from "./contest-queries";

const TOUCH = "pointer-coarse:h-11 max-sm:h-11";

/** A file nobody will see. Failing to delete it changes nothing here. */
const drop = (uploadId: string) => {
	removeUpload(uploadId).catch(() => undefined);
};

/**
 * The picture of the form. One uploaded here and not sent in is deleted again
 * when another one replaces it or the form closes, also when the upload ends
 * after that.
 */
function useEntryPicture(contest: ContestDetail) {
	const { myEntry, type } = contest;
	/** What is in the contest now; it stays until the new one is sent in. */
	const standing = myEntry?.removedReason === null ? myEntry : null;
	const [picture, setPicture] = useState<{ id: string; url: string } | null>(
		standing ? { id: standing.uploadId, url: standing.url } : null
	);
	const [problem, setProblem] = useState<string | null>(null);
	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const discard = () => {
		if (picture && picture.id !== standing?.uploadId) {
			drop(picture.id);
		}
	};
	const upload = usePictureUpload((file) => {
		if (!shown.current) {
			drop(file.id);
			return;
		}
		const wrong = file.animated
			? "Use a picture that does not move."
			: contestPictureProblem(type, file);
		setProblem(wrong);
		if (wrong) {
			drop(file.id);
			return;
		}
		discard();
		setPicture({ id: file.id, url: file.url });
	});
	return {
		discard,
		error: upload.error ?? problem,
		pending: upload.pending,
		picture,
		send: (file: File | undefined) => {
			setProblem(null);
			upload.send(file);
		},
	};
}

/**
 * Send in a picture, or change the one that is in. A dialog on a computer, a
 * drawer on a phone. Mount it when it opens: the fields start from the
 * player's entry once.
 */
export function EntryDialog({
	contest,
	onClose,
}: {
	contest: ContestDetail;
	onClose: () => void;
}) {
	const id = useId();
	const ids = { picture: `${id}-picture`, title: `${id}-title` };
	const { myEntry, type } = contest;
	const queryClient = useQueryClient();
	const uploadsOff = useQuery(mediaUploadStatusQuery).data?.enabled === false;
	const [title, setTitle] = useState(myEntry?.title ?? "");
	const art = useEntryPicture(contest);
	const form = useFormErrors();
	const save = useMutation({
		mutationFn: (body: ContestEntryBody) =>
			api.put<MyContestEntry>(`${contestPath(contest.id)}/entry`, body),
		onError: (error) => {
			toast.error(errorMessage(error));
			// The answer can be lost after the picture went in: see what stands.
			queryClient.invalidateQueries({ queryKey: contestKey(contest.id) });
		},
		onSuccess: (entry) => {
			if (myEntry && myEntry.uploadId !== entry.uploadId) {
				drop(myEntry.uploadId);
			}
			toast.success("Your picture is in the contest.");
			queryClient.invalidateQueries({ queryKey: contestKey(contest.id) });
			onClose();
		},
	});
	const close = () => {
		if (!save.isPending) {
			art.discard();
			onClose();
		}
	};
	const send = () => {
		if (art.picture && !art.pending) {
			save.mutate({ title: title.trim(), uploadId: art.picture.id });
		}
	};
	const checks = () => ({
		[ids.picture]: art.picture ? null : "Add your picture.",
		[ids.title]: title.trim() ? null : "Give your picture a title.",
	});
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : close())} open>
			<DialogContent>
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<DialogHeader>
						<DialogTitle>
							{myEntry ? "Change your picture" : "Send in your picture"}
						</DialogTitle>
						<DialogDescription>
							Send in only art you made yourself. Staff remove everything else.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={ids.title}>Title</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.title}
							maxLength={CONTEST_LIMITS.entryTitle}
							onChange={(e) => {
								setTitle(e.target.value);
								form.clear(ids.title);
							}}
							value={title}
							{...form.invalid(ids.title)}
						/>
						{form.error(ids.title)}
					</Field>
					<Field>
						<FieldLabel htmlFor={ids.picture}>Picture</FieldLabel>
						{art.picture ? (
							// biome-ignore lint/performance/noImgElement: a player's upload, served from the media storage
							<img
								alt="Your upload"
								className={cn(
									"rounded-xl bg-tint",
									type === "banner"
										? "aspect-[16/7] w-full object-cover"
										: "aspect-square max-w-40 object-contain"
								)}
								height={type === "banner" ? 280 : 256}
								src={art.picture.url}
								width={type === "banner" ? 640 : 256}
							/>
						) : null}
						<div>
							<PictureUploadButton
								className={TOUCH}
								disabled={uploadsOff || save.isPending}
								id={ids.picture}
								label={art.picture ? "Use another picture" : "Upload a picture"}
								onFile={(file) => {
									form.clear(ids.picture);
									art.send(file);
								}}
								pending={art.pending}
								{...form.invalid(ids.picture)}
							/>
						</div>
						{form.error(ids.picture)}
						{art.error ? (
							<p className="text-destructive text-sm" role="alert">
								{art.error}
							</p>
						) : null}
						<FieldDescription>
							{uploadsOff
								? "Uploads are turned off right now. Try again later."
								: CONTEST_PICTURE[type].note}
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							className={TOUCH}
							disabled={save.isPending}
							onClick={close}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							busy={save.isPending}
							className={TOUCH}
							disabled={art.pending}
							type="submit"
						>
							{save.isPending ? "Sending…" : "Send in"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
