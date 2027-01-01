import type { QueryKey } from "@tanstack/react-query";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { pollEvery, useActivity } from "./activity";
import { FOLDER_LIST_MS, folderChanged } from "./folder-lists";
import { keys } from "./keys";
import { useLivePoll } from "./live";
import { call, errorMessage, onEvent } from "./tauri";
import { inTime } from "./time-limit";
import type { CommandName, Commands, Events, ProgressEvent } from "./types";

export { keys } from "./keys";

export const useSettings = () =>
	useQuery({ queryFn: () => call("get_settings"), queryKey: keys.settings });
export const useGame = () =>
	useQuery({ queryFn: () => call("detect_game"), queryKey: keys.game });
export const useContent = () =>
	useQuery({
		queryFn: () => call("list_content_packs"),
		queryKey: keys.content,
		staleTime: FOLDER_LIST_MS,
	});
export const useCustom = () =>
	useQuery({
		queryFn: () => call("list_custom_entries"),
		queryKey: keys.custom,
		retry: false,
		staleTime: FOLDER_LIST_MS,
	});
export const useHuds = () =>
	useQuery({
		queryFn: () => call("list_huds"),
		queryKey: keys.huds,
		retry: false,
		staleTime: FOLDER_LIST_MS,
	});
/** Out of sight behind TF2 (activity.ts, #1101): these ask this often. */
const QUIET_POLL_MS = 5 * 60_000;

/**
 * Asked every 2 s while a HUD waits for TF2 to close; every 10 s while the
 * player is in the game, and again the moment they come back.
 */
export function useTf2Running(enabled: boolean) {
	const refetchInterval = pollEvery(useActivity(), 2000, 10_000);
	return useQuery({
		enabled,
		queryFn: () => call("tf2_running"),
		queryKey: keys.tf2Running,
		refetchInterval,
		staleTime: 0,
	});
}
/** Old Titan 2 DLC in tf/custom; scanned only once TF2 is found. */
export const useLegacy = (enabled: boolean) =>
	useQuery({
		enabled,
		queryFn: () => call("scan_legacy_content"),
		queryKey: keys.legacy,
		retry: false,
	});
/**
 * Polled every 30 s only while the live stream is not open; `servers` hints
 * refresh it. Every 5 minutes at most while the player is in the game.
 */
export function useServers() {
	const activity = useActivity();
	const refetchInterval = pollEvery(
		activity,
		useLivePoll(30_000),
		QUIET_POLL_MS
	);
	return useQuery({
		queryFn: () => call("list_servers"),
		queryKey: keys.servers,
		refetchInterval,
	});
}
/**
 * Today's legend, raid and community goal (#892), every 30 s (every 5
 * minutes while the player is in the game). Not `useLivePoll`: the live
 * stream sends no hints for these feeds, so it would slow them to the
 * 5-minute safety net.
 */
export function useLiveEvents() {
	const refetchInterval = pollEvery(useActivity(), 30_000, QUIET_POLL_MS);
	return useQuery({
		queryFn: () => call("live_events"),
		queryKey: keys.liveEvents,
		refetchInterval,
		retry: false,
	});
}
export const useAccount = () =>
	useQuery({ queryFn: () => call("get_account"), queryKey: keys.account });
export const useAppInfo = () =>
	useQuery({ queryFn: () => call("app_info"), queryKey: keys.info });

/**
 * Runs a command, toasts failures and invalidates the given queries.
 * `running` is said while it runs, for one whose question has closed.
 */
export function useCommand<K extends CommandName>(
	command: K,
	invalidate: readonly QueryKey[] = [],
	options: {
		error?: (error: unknown) => void;
		/** Errors the caller handles itself: no error toast. */
		quiet?: (error: unknown) => boolean;
		running?: string;
		success?: (result: Commands[K]["result"]) => string | null;
	} = {}
) {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (args: Commands[K]["args"]) =>
			inTime(
				command,
				(
					call as (
						c: K,
						a?: Commands[K]["args"]
					) => Promise<Commands[K]["result"]>
				)(command, args)
			),
		onError: (error) => {
			if (
				(error as { code?: string }).code !== "CANCELLED" &&
				!options.quiet?.(error)
			) {
				toast.error(errorMessage(error));
			}
			options.error?.(error);
		},
		onMutate: () =>
			options.running ? toast.loading(options.running) : undefined,
		onSettled: async (_result, _error, _args, running) => {
			if (running !== undefined) {
				toast.dismiss(running);
			}
			await Promise.all(
				invalidate.map((queryKey) => client.invalidateQueries({ queryKey }))
			);
		},
		onSuccess: (result) => {
			const message = options.success?.(result);
			if (message) {
				toast.success(message);
			}
		},
	});
}

export function useEvent<E extends keyof Events>(
	event: E,
	handler: (payload: Events[E]) => void
) {
	useEffect(() => {
		let unlisten: (() => void) | undefined;
		let disposed = false;
		onEvent(event, handler).then((fn) => {
			if (disposed) {
				fn();
			} else {
				unlisten = fn;
			}
		});
		return () => {
			disposed = true;
			unlisten?.();
		};
	}, [event, handler]);
}

/* Content progress lives in a module-level store fed by one app-wide
 * listener, so events (e.g. a failed auto-update) are kept whatever page is
 * shown. */
let progressState: Record<string, ProgressEvent> = {};
/** The data centre the last pack came from; its final event doesn't say. */
let servedFrom: string | null = null;
const progressSubscribers = new Set<() => void>();

function setProgress(next: Record<string, ProgressEvent>) {
	progressState = next;
	servedFrom =
		Object.values(next).find((event) => event.servedFrom)?.servedFrom ??
		servedFrom;
	for (const notify of progressSubscribers) {
		notify();
	}
}

const TERMINAL_PHASES = new Set<ProgressEvent["phase"]>([
	"cancelled",
	"done",
	"failed",
]);

/**
 * Forgets a pack's progress when it is stuck in a running phase (its command
 * failed or nothing is running); final events (e.g. "failed") are kept.
 */
export function clearContentProgress(key: string) {
	const current = progressState[key];
	if (current && !TERMINAL_PHASES.has(current.phase)) {
		dropContentProgress(key);
	}
}

/** Forgets how a pack's last run ended: an uninstalled one hasn't "failed". */
export function dropContentProgress(key: string) {
	const { [key]: _removed, ...rest } = progressState;
	setProgress(rest);
}

const subscribeProgress = (notify: () => void) => {
	progressSubscribers.add(notify);
	return () => progressSubscribers.delete(notify);
};
const progressSnapshot = () => progressState;

/** True while a progress event says the pack's operation is still running. */
export const isActivePhase = (phase: ProgressEvent["phase"] | undefined) =>
	phase !== undefined && !TERMINAL_PHASES.has(phase);

/** Whether a pack's operation runs; drawn again only when that changes. */
export const useIsActive = (key: string) =>
	useSyncExternalStore(subscribeProgress, () =>
		isActivePhase(progressState[key]?.phase)
	);

/** Mount once at the app root: records `content://progress` events. */
export function useContentProgressListener() {
	const client = useQueryClient();
	const record = useCallback(
		(event: ProgressEvent) => {
			setProgress({ ...progressState, [event.key]: event });
			// Also an update that ran by itself, with no command to wait for.
			if (TERMINAL_PHASES.has(event.phase)) {
				folderChanged(client);
			}
		},
		[client]
	);
	useEvent("content://progress", record);
	// A page built while packs install (the window back from the tray, #1101)
	// starts with their last progress; newer events win.
	useEffect(() => {
		call("content_progress")
			.then((events) => {
				const seeded = { ...progressState };
				for (const event of events) {
					seeded[event.key] ??= event;
				}
				setProgress(seeded);
			})
			.catch(() => undefined);
	}, []);
}

/** Airport code of the data centre the packs come from, once one has. */
export const useServedFrom = () =>
	useSyncExternalStore(subscribeProgress, () => servedFrom);

/** Latest progress event per content pack. */
export function useContentProgress() {
	return useSyncExternalStore(subscribeProgress, progressSnapshot);
}
