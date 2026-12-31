"use client";

import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { PictureUploadButton } from "@/components/core/picture-upload-button";
import { usePictureUpload } from "@/hooks/use-picture-upload";
import { outcomeUncertain } from "@/lib/api-client";
import { mediaUploadStatusQuery, removeUpload } from "@/lib/media-upload";

import { GroupAvatar } from "./group-avatar";

/** The buttons of these forms, high enough for a finger. */
export const TOUCH = "pointer-coarse:h-11 max-sm:h-11";

/** A file nobody will see. Failing to delete it changes nothing here. */
const drop = (uploadId: string) => {
	removeUpload(uploadId).catch(() => undefined);
};

/**
 * The picture of a group in a form. One uploaded here and not saved is deleted
 * again when another one replaces it or the form closes, also when the upload
 * ends after that.
 */
export function useGroupPicture(standing: string | null) {
	/** Undefined: left as it is. Null: taken off. */
	const [picked, setPicked] = useState<
		{ id: string; url: string } | null | undefined
	>(undefined);
	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	/** Sent, and the answer got lost: the group may show it by now (#5315). */
	const inUse = useRef<string | null>(null);
	const discard = () => {
		if (picked && picked.id !== inUse.current) {
			drop(picked.id);
		}
	};
	const upload = usePictureUpload((file) => {
		if (!shown.current) {
			drop(file.id);
			return;
		}
		discard();
		setPicked({ id: file.id, url: file.url });
	});
	return {
		clear: () => {
			discard();
			setPicked(standing ? null : undefined);
		},
		discard,
		error: upload.error,
		/** After a failed save: a picture that may be saved is never deleted. */
		failed: (error: unknown) => {
			if (picked && outcomeUncertain(error)) {
				inUse.current = picked.id;
			}
		},
		pending: upload.pending,
		/** For the server: undefined changes nothing, null takes it off. */
		pictureId: picked === undefined ? undefined : (picked?.id ?? null),
		send: upload.send,
		url: picked === undefined ? standing : (picked?.url ?? null),
	};
}

export function GroupPictureField({
	art,
	disabled,
	id,
	name,
}: {
	art: ReturnType<typeof useGroupPicture>;
	disabled: boolean;
	id: string;
	/** The group's name so far: its letters stand in for a picture. */
	name: string;
}) {
	const uploadsOff = useQuery(mediaUploadStatusQuery).data?.enabled === false;
	return (
		<Field>
			<FieldLabel htmlFor={id}>Picture (optional)</FieldLabel>
			<div className="flex flex-wrap items-center gap-3">
				<GroupAvatar
					chat={{ guild: null, name, picture: art.url }}
					className="size-14"
				/>
				<PictureUploadButton
					className={TOUCH}
					disabled={uploadsOff || disabled}
					id={id}
					label={art.url ? "Use another picture" : "Upload a picture"}
					onFile={art.send}
					pending={art.pending}
				/>
				{art.url ? (
					<Button
						aria-label="Remove the picture"
						className={TOUCH}
						disabled={disabled || art.pending}
						onClick={art.clear}
						type="button"
						variant="ghost"
					>
						Remove
					</Button>
				) : null}
			</div>
			{art.error ? (
				<p className="text-destructive text-sm" role="alert">
					{art.error}
				</p>
			) : null}
			{uploadsOff ? (
				<FieldDescription>
					Uploads are turned off right now. Try again later.
				</FieldDescription>
			) : null}
		</Field>
	);
}
