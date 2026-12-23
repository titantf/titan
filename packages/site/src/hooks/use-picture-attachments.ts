"use client";

import type { MediaUploadStatus } from "@hype/contracts/media-uploads";
import { useQueryClient } from "@tanstack/react-query";
import {
	type DragEvent,
	useCallback,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";

import {
	mediaUploadStatusQuery,
	picturesOf,
	removeUpload,
	uploadErrorText,
	uploadPicture,
} from "@/lib/media-upload";
import {
	type AttachedPicture,
	createAttachments,
	MAX_ATTACHED,
	picturesLength,
	storedUrl,
} from "@/lib/picture-attachments";
import { toast } from "@/lib/toast";

const NONE: readonly AttachedPicture[] = [];

const create = (posted: readonly string[]) =>
	createAttachments(
		{
			errorText: uploadErrorText,
			preview: (file) => URL.createObjectURL(file),
			release: (preview) => URL.revokeObjectURL(preview),
			remove: removeUpload,
			upload: uploadPicture,
		},
		posted
	);

const NO_URLS: readonly string[] = [];

/**
 * The pictures of a composer: picked, pasted or dropped, uploaded while the
 * player writes, and sent with the text (`withPictures`). Those that were
 * never posted are deleted again (lib/picture-attachments.ts). `posted` are
 * the pictures of a post that is edited: read once, on the first render.
 */
export function usePictureAttachments(posted: readonly string[] = NO_URLS) {
	const [store] = useState(() => create(posted));
	const queryClient = useQueryClient();
	const items = useSyncExternalStore(store.subscribe, store.get, () => NONE);

	useEffect(() => {
		store.open();
		const leave = () => store.leaving();
		const back = (event: PageTransitionEvent) => {
			if (event.persisted) {
				store.returned();
			}
		};
		window.addEventListener("pagehide", leave);
		window.addEventListener("pageshow", back);
		return () => {
			window.removeEventListener("pagehide", leave);
			window.removeEventListener("pageshow", back);
			store.close();
		};
	}, [store]);

	const add = useCallback(
		(files: readonly File[]) => {
			if (store.add(files) > 0) {
				toast.error(`At most ${MAX_ATTACHED} pictures at once.`);
			}
		},
		[store]
	);

	const urls = items.flatMap((item) => storedUrl(item) ?? []);
	const enabled = () =>
		queryClient.getQueryData<MediaUploadStatus>(mediaUploadStatusQuery.queryKey)
			?.enabled === true;

	return {
		add,
		/**
		 * For the whole card: a picture dropped beside the text counts too.
		 * With uploads off the browser does what it did before.
		 */
		dropZone: {
			onDragOver: (event: DragEvent) => {
				if (!event.dataTransfer.types.includes("Files")) {
					return;
				}
				queryClient.prefetchQuery(mediaUploadStatusQuery);
				if (enabled()) {
					event.preventDefault();
				}
			},
			onDrop: (event: DragEvent) => {
				if (event.defaultPrevented || !enabled()) {
					return;
				}
				const files = picturesOf(event.dataTransfer);
				if (files.length > 0) {
					event.preventDefault();
					add(files);
				}
			},
		},
		has: items.length > 0,
		items,
		/** Characters they take of the text's limit. */
		length: picturesLength(urls),
		/** None is on its way or failed: the post may go out. */
		ready: items.every(({ state }) => state === "done"),
		store,
		urls,
	};
}

export type PictureAttachments = ReturnType<typeof usePictureAttachments>;
