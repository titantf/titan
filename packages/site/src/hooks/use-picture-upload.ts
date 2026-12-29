"use client";

import type { MediaUpload } from "@hype/contracts/media-uploads";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import {
	mediaUploadStatusQuery,
	uploadErrorText,
	uploadPicture,
} from "@/lib/media-upload";
import { holdForm } from "@/lib/picture-hold";
import { toast } from "@/lib/toast";

/**
 * Sending a picture from a form field or a toolbar. `enabled` is false until
 * the server says it takes uploads, and stays false where no media storage is
 * set up: the control then offers its link box only. `form` is the form the
 * picture is for, which waits for it.
 */
export function usePictureUpload(
	onUploaded: (upload: MediaUpload) => void,
	form?: () => HTMLFormElement | null | undefined
) {
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const status = useQuery(mediaUploadStatusQuery);
	const upload = useMutation({
		mutationFn: async (file: File) => {
			const release = holdForm(form?.());
			try {
				return await uploadPicture(file);
			} finally {
				release();
			}
		},
		onError: (error) => {
			// The popover it was picked in is closed: `error` shows nowhere.
			if (!shown.current) {
				toast.error(uploadErrorText(error));
			}
		},
		onSuccess: onUploaded,
	});
	return {
		enabled: status.data?.enabled === true,
		/** Why the last try failed, or null. */
		error: upload.error ? uploadErrorText(upload.error) : null,
		pending: upload.isPending,
		reset: upload.reset,
		send: (file: File | undefined) => {
			if (file && !upload.isPending) {
				upload.mutate(file);
			}
		},
	};
}
