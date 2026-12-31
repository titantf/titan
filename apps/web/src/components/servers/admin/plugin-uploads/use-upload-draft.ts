"use client";

import {
	PLUGIN_UPLOAD_MAX_BYTES,
	PLUGIN_UPLOAD_MAX_FILES,
	PLUGIN_UPLOADS_PATH,
} from "@hype/contracts/plugin-upload-paths";
import {
	emptyTargets,
	type PluginUploadDetail,
	type PluginUploadTargets,
} from "@hype/contracts/staff-plugin-uploads";
import { formatBytes } from "@hype/contracts/staff-server-hosts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { errorMessage } from "@/lib/api-client";
import { sendForm } from "@/lib/send-form";
import { toast } from "@/lib/toast";

import { addPicked, type PickedFile, pickedBytes } from "./picked-files";
import { savedText, uploadForm } from "./upload-model";
import { uploadCheckQuery, useKeepUpload } from "./upload-queries";

/** Too much to send at all; the server checks the same limits. */
function sizeProblem(files: readonly PickedFile[]): string | null {
	if (files.length > PLUGIN_UPLOAD_MAX_FILES) {
		return `That is more than ${PLUGIN_UPLOAD_MAX_FILES} files. Leave some out.`;
	}
	const bytes = pickedBytes(files);
	return bytes > PLUGIN_UPLOAD_MAX_BYTES
		? `These files are ${formatBytes(bytes)} together; ${formatBytes(PLUGIN_UPLOAD_MAX_BYTES)} is the most. Leave some out.`
		: null;
}

/**
 * An upload that is not saved yet: the picked files, the server's check of
 * them, the chosen servers and the save. `onSaved` runs before the page moves.
 */
export function useUploadDraft(onSaved: (upload: PluginUploadDetail) => void) {
	const keepUpload = useKeepUpload();
	const [files, setFiles] = useState<PickedFile[]>([]);
	const [keep, setKeep] = useState(true);
	/** Null until staff pick: a next version starts with the servers it has. */
	const [picked, setPicked] = useState<PluginUploadTargets | null>(null);
	const tooMuch = sizeProblem(files);
	const sending = files.length > 0 && !tooMuch;
	const query = useQuery(uploadCheckQuery(files, keep, sending));
	const check = sending ? query.data : undefined;
	const existing = check?.existing ?? null;
	const targets = picked ?? existing?.targets ?? emptyTargets();
	const save = useMutation({
		mutationFn: () =>
			sendForm<PluginUploadDetail>(
				"POST",
				PLUGIN_UPLOADS_PATH,
				uploadForm(files, {
					keep,
					seen: existing
						? { id: existing.id, revision: existing.revision }
						: null,
					targets,
				})
			),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not save the plugin"));
			// The current version may have changed since the check: look again.
			query.refetch().catch(() => undefined);
		},
		onSuccess: (upload) => {
			keepUpload(upload);
			toast.success(savedText(upload));
			onSaved(upload);
		},
	});
	const change = (next: PickedFile[]) => {
		setFiles(next);
		if (next.length === 0) {
			setKeep(true);
			setPicked(null);
		}
	};
	return {
		add: (added: readonly PickedFile[]) => change(addPicked(files, added)),
		busy: save.isPending || save.isSuccess,
		check,
		files,
		keep,
		/** Another path for a file; the last one wins when two get the same. */
		move: (from: string, to: string) =>
			change(
				addPicked(
					[],
					files.map((file) =>
						file.path === from ? { ...file, path: to } : file
					)
				)
			),
		query,
		remove: (path: string) =>
			change(files.filter((file) => file.path !== path)),
		save: () => save.mutate(),
		/** The files go to the server: there are some, and not too many. */
		sending,
		setKeep,
		setPicked,
		targets,
		tooMuch,
	};
}

export type UploadDraft = ReturnType<typeof useUploadDraft>;
