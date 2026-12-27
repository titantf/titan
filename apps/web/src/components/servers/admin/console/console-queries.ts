"use client";

import type {
	ConsoleFeed,
	ConsoleFilter,
	ConsoleHistory,
	ConsoleServer,
	ConsoleServerList,
} from "@hype/contracts/server-console";
import type {
	ServerMessageList,
	ServerMessageShow,
} from "@hype/contracts/server-messages";
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import type { Route } from "next";

import { api, errorMessage } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { type FeedState, mergeFeed, NO_FEED } from "./feed";

const CONSOLE_API = "/api/servers/admin/console";
const LIST_POLL_MS = 15_000;
/** New lines are asked for this often while the page is in view. */
const FEED_POLL_MS = 2000;

/** How far the last messages to the servers are. */
const MESSAGES_POLL_MS = 5000;

const MESSAGES_KEY = ["servers", "admin", "console", "messages"] as const;
const SERVERS_KEY = ["servers", "admin", "console", "servers"] as const;

export const consoleHref = (server: Pick<ConsoleServer, "label">) =>
	`/admin/servers/${server.label}/console` as Route;

/** Every server the viewer may follow, and what they may do there. */
export const consoleServersQuery = queryOptions({
	queryFn: () => api.get<ConsoleServerList>(`${CONSOLE_API}/servers`),
	queryKey: SERVERS_KEY,
	retry: false,
});

export const useConsoleServers = () =>
	useQuery({
		...consoleServersQuery,
		refetchInterval: livePoll(LIST_POLL_MS),
	});

/**
 * The console of these servers, kept up to date. Each read asks only for the
 * lines after the ones already here.
 */
export function useConsoleFeed(ids: readonly string[]) {
	const queryClient = useQueryClient();
	const queryKey = ["servers", "admin", "console", "lines", ids.join(",")];
	return useQuery({
		enabled: ids.length > 0,
		queryFn: async () => {
			const before = queryClient.getQueryData<FeedState>(queryKey) ?? NO_FEED;
			const { servers } = await api.get<ConsoleFeed>(`${CONSOLE_API}/lines`, {
				after: ids.map((id) => before.cursors[id] ?? "").join(","),
				servers: ids.join(","),
			});
			return mergeFeed(before, servers);
		},
		queryKey,
		refetchInterval: livePoll(FEED_POLL_MS),
		retry: false,
		// The lists are long, and `mergeFeed` keeps the old one when nothing is new.
		structuralSharing: false,
	});
}

export const readHistory = (
	server: string,
	before: number | null,
	{ kinds, q }: ConsoleFilter
) =>
	api.get<ConsoleHistory>(`${CONSOLE_API}/history`, {
		server,
		...(before === null ? {} : { before: String(before) }),
		...(kinds.length > 0 ? { kinds: kinds.join(",") } : {}),
		...(q ? { q } : {}),
	});

export function useSendCommand(onSent: () => void) {
	return useMutation({
		mutationFn: (input: {
			command: string;
			confirmed: boolean;
			serverId: string;
		}) => api.post<{ id: string }>(`${CONSOLE_API}/command`, input),
		onError: (error) =>
			toast.error(errorMessage(error, "The command was not sent")),
		onSuccess: onSent,
	});
}

/** The last messages to the servers, and which servers got them (#2906). */
export const useServerMessages = () =>
	useQuery({
		queryFn: () => api.get<ServerMessageList>(`${CONSOLE_API}/messages`),
		queryKey: MESSAGES_KEY,
		refetchInterval: livePoll(MESSAGES_POLL_MS),
		retry: false,
	});

export function useSendMessage(onSent: () => void) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			servers: "all" | string[];
			show: ServerMessageShow;
			text: string;
		}) => api.post<{ id: string }>(`${CONSOLE_API}/messages`, input),
		onError: (error) =>
			toast.error(errorMessage(error, "The message was not sent")),
		onSuccess: () => {
			toast.success("Message sent");
			onSent();
			return queryClient.invalidateQueries({ queryKey: MESSAGES_KEY });
		},
	});
}

/** Saves a setting of the console (`path` and body), then reads the list again. */
export function useSaveConsole<Body>(path: string, onSaved?: () => void) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (body: Body) =>
			api.put<{ ok: true }>(`${CONSOLE_API}${path}`, body),
		onError: (error) => toast.error(errorMessage(error, "Not saved")),
		onSuccess: () => {
			toast.success("Saved");
			onSaved?.();
			return queryClient.invalidateQueries({ queryKey: SERVERS_KEY });
		},
	});
}
