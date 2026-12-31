"use client";

import { PLUGIN_UPLOADS_PATH } from "@hype/contracts/plugin-upload-paths";
import type {
	PluginUploadCheck,
	PluginUploadDetail,
	PluginUploadList,
} from "@hype/contracts/staff-plugin-uploads";
import {
	keepPreviousData,
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import type { Route } from "next";

import { api, errorMessage } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { sendForm } from "@/lib/send-form";
import { toast } from "@/lib/toast";

import { type PickedFile, pickedKey } from "./picked-files";
import {
	isMoving,
	type UploadChange,
	undoOf,
	uploadForm,
} from "./upload-model";

export const UPLOADS_HREF = "/admin/servers/plugins/uploads" satisfies Route;
export const NEW_UPLOAD_HREF =
	"/admin/servers/plugins/uploads/new" satisfies Route;
export const uploadHref = (id: string) => `${UPLOADS_HREF}/${id}` as Route;

const UPLOADS_KEY = ["servers", "admin", "plugin-uploads"] as const;
/** Servers fetch their files every minute: ask more often while one waits. */
const MOVING_POLL_MS = 15_000;
const CALM_POLL_MS = 60_000;

export const uploadsQuery = queryOptions({
	queryFn: () => api.get<PluginUploadList>(PLUGIN_UPLOADS_PATH),
	queryKey: [...UPLOADS_KEY, "list"],
	refetchInterval: livePoll<PluginUploadList>((data) =>
		data?.items.some(isMoving) ? MOVING_POLL_MS : CALM_POLL_MS
	),
});

export const uploadQuery = (id: string) =>
	queryOptions({
		queryFn: () => api.get<PluginUploadDetail>(`${PLUGIN_UPLOADS_PATH}/${id}`),
		queryKey: [...UPLOADS_KEY, "one", id],
		refetchInterval: livePoll<PluginUploadDetail>((data) =>
			data && isMoving(data) ? MOVING_POLL_MS : CALM_POLL_MS
		),
		retry: false,
	});

/** The preview of the picked files. The server stores nothing for it. */
export const uploadCheckQuery = (
	files: readonly PickedFile[],
	keep: boolean,
	enabled: boolean
) =>
	queryOptions({
		enabled,
		gcTime: 0,
		placeholderData: keepPreviousData,
		queryFn: ({ signal }) =>
			sendForm<PluginUploadCheck>(
				"POST",
				`${PLUGIN_UPLOADS_PATH}/check`,
				uploadForm(files, { keep }),
				{ idempotencyKey: false, signal }
			),
		queryKey: [...UPLOADS_KEY, "check", keep, pickedKey(files)],
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
	});

/** Puts a saved upload in the cache and reads the list again. */
export function useKeepUpload() {
	const queryClient = useQueryClient();
	return (upload: PluginUploadDetail) => {
		queryClient.setQueryData(uploadQuery(upload.id).queryKey, upload);
		queryClient
			.invalidateQueries({ queryKey: uploadsQuery.queryKey })
			.catch(() => undefined);
	};
}

function send(id: string, change: UploadChange) {
	const { kind, ...body } = change;
	const path = `${PLUGIN_UPLOADS_PATH}/${id}/${kind}`;
	return kind === "targets"
		? api.put<PluginUploadDetail>(path, body)
		: api.post<PluginUploadDetail>(path, body);
}

const DONE: Record<UploadChange["kind"], string> = {
	remove: "Removed. Servers let go of it at their next map change",
	restore: "Put back. It loads at each server's next map change",
	retry: "The server tries it again at its next map change",
	return: "Version changed. It loads at each server's next map change",
	targets: "Servers saved. It applies at each server's next map change",
};

/** Every change to a saved upload; the answer is the upload as it is now. */
export function useChangeUpload(id: string) {
	const queryClient = useQueryClient();
	const keep = useKeepUpload();
	const { queryKey } = uploadQuery(id);
	const failed = (error: unknown) => {
		toast.error(errorMessage(error, "Could not save the change"));
		// Somebody else may have changed it: show how it is now.
		queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
	};
	const takeBack = async (change: UploadChange) => {
		try {
			keep(await send(id, change));
			toast.success(DONE[change.kind]);
		} catch (error) {
			failed(error);
		}
	};
	return useMutation({
		mutationFn: (change: UploadChange) => send(id, change),
		onError: failed,
		onMutate: () => ({ before: queryClient.getQueryData(queryKey) }),
		onSuccess: (upload, change, { before }) => {
			keep(upload);
			const undo = undoOf(change, before, upload);
			toast.success(
				DONE[change.kind],
				undo
					? { action: { label: "Undo", onClick: () => takeBack(undo) } }
					: undefined
			);
		},
	});
}
