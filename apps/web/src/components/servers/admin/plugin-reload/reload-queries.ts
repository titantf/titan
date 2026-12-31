"use client";

import {
	PLUGIN_RELOADS_PATH,
	type ServerReloadRequest,
	type ServerReloadSent,
	type ServerReloadStatus,
} from "@hype/contracts/staff-server-reload";
import { queryOptions, useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import { useState } from "react";

import { api, errorMessage } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { allAnswered, type ReloadSend } from "./reload-model";

export const RELOAD_HREF = "/admin/servers/plugins/reload" satisfies Route;

/** A server asks for its commands every few seconds. */
const ASK_MS = 2000;
/** A plugin that dies in the reload never answers: stop asking on our own. */
const GIVE_UP_MS = 90_000;

/** What the servers answered so far to a reload sent at `sentAt`. */
export const reloadStatusQuery = (ids: readonly string[], sentAt: number) =>
	queryOptions({
		enabled: ids.length > 0,
		queryFn: () =>
			api.get<ServerReloadStatus>(
				`${PLUGIN_RELOADS_PATH}?ids=${ids.join(",")}`
			),
		queryKey: ["servers", "admin", "plugin-reloads", ...ids],
		refetchInterval: livePoll<ServerReloadStatus>((data) =>
			allAnswered(data?.items) || Date.now() - sentAt > GIVE_UP_MS
				? false
				: ASK_MS
		),
		retry: false,
	});

/**
 * Sends a reload. `sends` is what went out: the reload, then what
 * `reloadHeld` sent to the servers it had left out.
 */
export function useReload() {
	const [sends, setSends] = useState<readonly ReloadSend[]>([]);
	const { isPending, mutate } = useMutation({
		mutationFn: async (request: ServerReloadRequest): Promise<ReloadSend> => {
			const sentAt = Date.now();
			const sent = await api.post<ServerReloadSent>(
				PLUGIN_RELOADS_PATH,
				request
			);
			return { request, sent, sentAt };
		},
		onError: (error) => {
			toast.error(errorMessage(error, "Could not send the reload"));
		},
		onMutate: ({ duringRun }) => {
			// A new reload starts empty; the held servers add to the last one.
			if (!duringRun) {
				setSends([]);
			}
		},
		onSuccess: (send) => {
			setSends((earlier) => [...earlier, send]);
		},
	});
	const reloadHeld = (serverIds: string[]) => {
		const [first] = sends;
		if (first) {
			mutate({ ...first.request, duringRun: true, serverIds });
		}
	};
	return { isPending, mutate, reloadHeld, sends };
}
