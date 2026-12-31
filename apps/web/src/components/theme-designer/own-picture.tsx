"use client";

import type { MediaUpload } from "@hype/contracts/media-uploads";
import { useRef, useState } from "react";

import { PictureUploadButton } from "@/components/core/picture-upload-button";
import { usePictureUpload } from "@/hooks/use-picture-upload";
import { removeUpload } from "@/lib/media-upload";

/** Why a picture cannot be used, or null. */
export function pictureTrouble(
	{ animated, width }: Pick<MediaUpload, "animated" | "width">,
	minWidth: number
): string | null {
	if (animated) {
		return "This picture is animated. Pick a still one.";
	}
	return width < minWidth
		? `This picture is ${width} pixels wide. It needs at least ${minWidth}.`
		: null;
}

/**
 * Why an uploaded picture cannot be used, or null. The file of a refused one
 * is deleted again: nothing shows it, and it would count as the player's.
 */
export function checkUploaded(
	media: Pick<MediaUpload, "animated" | "id" | "width">,
	minWidth: number,
	remove: (id: string) => Promise<void> = removeUpload
): string | null {
	const trouble = pictureTrouble(media, minWidth);
	if (trouble) {
		// Best effort: the player is told about the picture, not about this.
		remove(media.id).catch(() => undefined);
	}
	return trouble;
}

/**
 * The player's own picture for something they design: the button, what the
 * picture must be, and why one was refused.
 */
export function OwnPicture({
	has,
	minWidth,
	note = "",
	onPick,
}: {
	/** There is a picture already. */
	has: boolean;
	minWidth: number;
	/** What else the picture should be. */
	note?: string;
	/** A file was picked; what it gives back gets the picture once it is up. */
	onPick: () => (media: MediaUpload, file: File) => Promise<void> | void;
}) {
	const sent = useRef<{ file: File; put: ReturnType<typeof onPick> } | null>(
		null
	);
	const [refused, setRefused] = useState<string | null>(null);
	const upload = usePictureUpload(async (media) => {
		const from = sent.current;
		const trouble = checkUploaded(media, minWidth);
		setRefused(trouble);
		if (from && !trouble) {
			await from.put(media, from.file);
		}
	});
	const problem = refused ?? upload.error;
	const size = `At least ${minWidth} pixels wide, and not animated.`;
	return (
		<div className="space-y-2">
			<PictureUploadButton
				className="h-11 w-full lg:h-10"
				disabled={!upload.enabled}
				label={has ? "Change the picture" : "Add a picture"}
				onFile={(file) => {
					if (file) {
						setRefused(null);
						sent.current = { file, put: onPick() };
						upload.send(file);
					}
				}}
				pending={upload.pending}
			/>
			<p
				className={
					problem ? "text-destructive text-sm" : "text-muted-foreground text-xs"
				}
				role={problem ? "alert" : undefined}
			>
				{problem ?? (note ? `${size} ${note}` : size)}
			</p>
		</div>
	);
}
