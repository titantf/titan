"use client";

import type {
	ServerTemplate,
	ServerTemplateList,
	TemplateServer,
} from "@hype/contracts/staff-server-templates";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiError, api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { ServerAssignment } from "./template-assign";
import {
	TEMPLATES_API,
	templateListQuery,
	templateQuery,
	useKeepTemplate,
} from "./template-queries";

/** The list with the servers as they were just saved. */
function withServers(
	list: ServerTemplateList,
	{ id, serverIds }: ServerTemplate
): ServerTemplateList {
	const templateOf = (server: TemplateServer) => {
		if (serverIds.includes(server.id)) {
			return id;
		}
		return server.templateId === id ? null : server.templateId;
	};
	return {
		...list,
		items: list.items.map((item) => ({
			...item,
			// A server is on one template at most: it left the one it was on.
			serverIds:
				item.id === id
					? serverIds
					: item.serverIds.filter((serverId) => !serverIds.includes(serverId)),
		})),
		servers: list.servers.map((server) => ({
			...server,
			templateId: templateOf(server),
		})),
	};
}

/**
 * Saves which servers load a template. The one way to do it: the Servers tab
 * of a template and "Change template" on a server's page both use it. `leaves`
 * is the template a server moves off, so its own page is read again.
 */
export function useAssignServers({
	assignment,
	leaves,
	onSaved,
	saved: savedText,
}: {
	/** Read when the save starts; throws when it can not be saved any more. */
	assignment: () => Promise<ServerAssignment> | ServerAssignment;
	leaves?: string | null;
	onSaved: () => void;
	/** The message after the save. */
	saved: string;
}) {
	const keep = useKeepTemplate();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async () => {
			const { serverIds, templateId, was } = await assignment();
			return await api.put<ServerTemplate>(
				`${TEMPLATES_API}/${templateId}/servers`,
				{ serverIds, was }
			);
		},
		onError: (error) => {
			// Load what the other staff member saved, so the next try starts from it.
			if (error instanceof ApiError && error.code === "TEMPLATE_CHANGED") {
				queryClient.invalidateQueries({
					queryKey: templateListQuery.queryKey,
				});
			}
			toast.error(errorMessage(error, "Could not save the servers"));
		},
		onSuccess: (saved) => {
			// The list shows the save at once, so nothing waits for it to load.
			queryClient.setQueryData(
				templateListQuery.queryKey,
				(list) => list && withServers(list, saved)
			);
			keep(saved);
			if (leaves && leaves !== saved.id) {
				queryClient.invalidateQueries({
					queryKey: templateQuery(leaves).queryKey,
				});
			}
			onSaved();
			toast.success(savedText);
		},
	});
}
