"use client";

import type {
	ServerThemeLook,
	ServerThemePreset,
	ServerThemePresetList,
} from "@hype/contracts/staff-server-theme-looks";
import {
	type ServerThemeList,
	type ServerThemeState,
	THEME_AUTO,
	type ThemeWhere,
	themeTitle,
} from "@hype/contracts/staff-server-themes";
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import type { Route } from "next";

import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

export const THEMES_API = "/api/servers/admin/themes";
export const THEMES_HREF = "/admin/servers/themes" satisfies Route;
export const themesHref = (id: string) => `${THEMES_HREF}/${id}` as Route;

const PRESETS_API = `${THEMES_API}/presets`;
export const NEW_PRESET_HREF =
	"/admin/servers/themes/presets/new" satisfies Route;
export const presetHref = (name: string) =>
	`${THEMES_HREF}/presets/${name}` as Route;
export const copyPresetHref = (name: string) =>
	`${NEW_PRESET_HREF}?from=${name}` as Route;

const THEMES_KEY = ["servers", "admin", "themes"] as const;
/** While the server has not answered a choice yet. */
const ANSWER_POLL_MS = 2000;

/** Read again only while a choice waits for the server's answer. */
const answerPoll = (data: ServerThemeState | undefined) =>
	data?.asked?.waiting ? ANSWER_POLL_MS : false;

export const themeServersQuery = queryOptions({
	queryFn: () => api.get<ServerThemeList>(THEMES_API),
	queryKey: [...THEMES_KEY, "list"],
});

export const themePresetsQuery = queryOptions({
	queryFn: () => api.get<ServerThemePresetList>(PRESETS_API),
	queryKey: [...THEMES_KEY, "presets"],
});

const NO_PRESETS: readonly ServerThemePreset[] = [];

/** The presets of staff, and the title of any theme, preset or choice. */
export function useThemePresets() {
	const presets = useQuery(themePresetsQuery).data?.items ?? NO_PRESETS;
	return {
		presets,
		titleOf: (name: string): string =>
			presets.find((preset) => preset.name === name)?.title ?? themeTitle(name),
	};
}

export const serverThemeQuery = (id: string) =>
	queryOptions({
		queryFn: () => api.get<ServerThemeState>(`${THEMES_API}/${id}`),
		queryKey: [...THEMES_KEY, "server", id],
		refetchInterval: livePoll<ServerThemeState>(answerPoll),
		retry: false,
	});

export interface ThemeChoice {
	/** The map staff were looking at. */
	map: string;
	theme: string;
	where: ThemeWhere;
}

/** Send a choice to the server; its answer shows on the page when it comes. */
export function useChooseTheme(id: string) {
	const queryClient = useQueryClient();
	const reread = (queryKey: readonly unknown[]) =>
		queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
	return useMutation({
		mutationFn: (choice: ThemeChoice) =>
			api.post<ServerThemeState>(`${THEMES_API}/${id}`, choice),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not send the theme"));
			// The map may have changed: show the one that runs now.
			return reread(serverThemeQuery(id).queryKey);
		},
		onSuccess: (next) => {
			queryClient.setQueryData(serverThemeQuery(id).queryKey, next);
			toast.success("Sent to the server");
			return reread(themeServersQuery.queryKey);
		},
	});
}

export interface PresetSave {
	look: ServerThemeLook;
	/** The preset to change; null = a new one. */
	name: string | null;
	/** `updatedAt` of the preset the form was opened with. */
	seen: string | undefined;
	title: string;
}

/** Save a new preset, or change one, on every server. */
export function useSavePreset() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ look, name, seen, title }: PresetSave) =>
			name === null
				? api.post<ServerThemePreset>(PRESETS_API, { look, title })
				: api.patch<ServerThemePreset>(`${PRESETS_API}/${name}`, {
						look,
						seen,
						title,
					}),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not save the preset"));
			// Opened again, the form starts from what is saved now.
			queryClient.invalidateQueries({ queryKey: themePresetsQuery.queryKey });
		},
		onSuccess: (saved) => {
			queryClient.setQueryData(themePresetsQuery.queryKey, (list) =>
				list
					? {
							items: [
								...list.items.filter(({ name }) => name !== saved.name),
								saved,
							].sort((a, b) => a.title.localeCompare(b.title)),
						}
					: undefined
			);
			toast.success(`Saved ${saved.title}. The servers are fetching it.`);
		},
	});
}

export function useDeletePreset() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (name: string) => api.delete(`${PRESETS_API}/${name}`),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not delete the preset"));
		},
		onSettled: () =>
			queryClient
				.invalidateQueries({ queryKey: themePresetsQuery.queryKey })
				.catch(() => undefined),
		onSuccess: () => {
			toast.success("Preset deleted");
		},
	});
}

/** One theme for every map of every server; `auto` takes it back. */
export function useThemeEverywhere() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (theme: string) =>
			api.post<{ servers: number }>(`${THEMES_API}/every`, { theme }),
		onError: (error) => {
			toast.error(errorMessage(error, "Could not send the theme"));
		},
		onSuccess: ({ servers }, theme) => {
			const count = countLabel(servers, "server");
			toast.success(
				theme === THEME_AUTO ? `Taken back on ${count}` : `Sent to ${count}`
			);
			return queryClient
				.invalidateQueries({ queryKey: THEMES_KEY })
				.catch(() => undefined);
		},
	});
}
