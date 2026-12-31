"use client";

import {
	SPONSORED_PLUGIN_UPLOAD_PATH,
	type SponsoredPlugin,
	type SponsoredPluginList,
} from "@hype/contracts/sponsored-plugin-uploads";
import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";

import { api, errorMessage, withQuery } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { sendForm } from "@/lib/send-form";
import { toast } from "@/lib/toast";

import type { PickedFile } from "../admin/plugin-uploads/picked-files";
import { uploadForm } from "../admin/plugin-uploads/upload-model";
import { sponsoredApi, sponsoredPanelQuery } from "./panel-queries";

/** While staff have it, or the server has yet to load it. */
const OPEN_POLL_MS = 60_000;

const isMoving = ({ rollout, state }: SponsoredPlugin): boolean =>
	state === "waiting" || rollout === "waiting";

/** The plugins uploaded for one sponsored server, newest first. */
export const sponsoredPluginsQuery = (serverId: string) =>
	queryOptions({
		queryFn: () =>
			api.get<SponsoredPluginList>(sponsoredApi(serverId, "/plugins")),
		queryKey: ["servers", "sponsored", "plugins", serverId],
		refetchInterval: livePoll<SponsoredPluginList>((list) =>
			list?.items.some(isMoving) ? OPEN_POLL_MS : false
		),
	});

/** Reads the plugins and the panel's "Recent changes" again. */
function useRefreshPlugins(serverId: string): () => Promise<void> {
	const queryClient = useQueryClient();
	return async () => {
		await Promise.all([
			queryClient.invalidateQueries({
				queryKey: sponsoredPluginsQuery(serverId).queryKey,
			}),
			queryClient.invalidateQueries({
				queryKey: sponsoredPanelQuery(serverId).queryKey,
			}),
		]);
	};
}

/** Sends one plugin with its source to staff. */
export function useUploadSponsoredPlugin(serverId: string, onSent: () => void) {
	const refresh = useRefreshPlugins(serverId);
	return useMutation({
		mutationFn: (files: readonly PickedFile[]) =>
			sendForm<SponsoredPlugin>(
				"POST",
				withQuery(SPONSORED_PLUGIN_UPLOAD_PATH, { serverId }),
				uploadForm(files, { keep: true })
			),
		onError: (error) =>
			toast.error(errorMessage(error, "The plugin could not be sent")),
		onSettled: refresh,
		onSuccess: ({ name }) => {
			onSent();
			toast.success(`${name} was sent to staff.`);
		},
	});
}

/** Takes an approved plugin off the server. */
export function useRemoveSponsoredPlugin(serverId: string) {
	const refresh = useRefreshPlugins(serverId);
	return useMutation({
		mutationFn: ({ id }: SponsoredPlugin) =>
			api.post<{ ok: true }>(sponsoredApi(serverId, `/plugins/${id}/remove`)),
		onError: (error) =>
			toast.error(errorMessage(error, "The plugin could not be removed")),
		onSettled: refresh,
		onSuccess: (_, { name }) =>
			toast.success(`${name} leaves your server at the next map change`),
	});
}

/** Takes back a plugin staff have not decided on. */
export function useWithdrawSponsoredPlugin(serverId: string) {
	const refresh = useRefreshPlugins(serverId);
	return useMutation({
		mutationFn: ({ id }: SponsoredPlugin) =>
			api.delete<{ ok: true }>(sponsoredApi(serverId, `/plugins/${id}`)),
		onError: (error) =>
			toast.error(errorMessage(error, "The plugin could not be withdrawn")),
		onSettled: refresh,
		onSuccess: (_, { name }) => toast.success(`${name} was withdrawn`),
	});
}
