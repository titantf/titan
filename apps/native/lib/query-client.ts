// One QueryClient for the app, persisted to AsyncStorage so screens open with
// the last data while offline, and wired to React Native's network + app
// state (TanStack only knows browser events by default).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import {
	focusManager,
	onlineManager,
	type Query,
	QueryClient,
} from "@tanstack/react-query";
import * as Network from "expo-network";
import { AppState, Platform } from "react-native";

import { APP_VERSION, apiFetch } from "@/lib/api";
import { finishOwedSignOuts } from "@/lib/auth-client";
import { retryDelay, shouldRetryMutation, shouldRetryQuery } from "@/lib/cache";
import { clearDrafts, restorePosted } from "@/lib/drafts";
import {
	REPEAT_WINDOW_MS,
	registerMutationReplay,
	shouldPersistMutation,
} from "@/lib/mutations";
import { readCache, writeCache } from "@/lib/saved-cache";
import { sessionGate } from "@/lib/session-store";

const DAY_MS = 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
	defaultOptions: {
		mutations: {
			// Long enough to recognise the same purchase pressed again.
			gcTime: REPEAT_WINDOW_MS,
			// Paused while offline and resumed on reconnect with the same
			// variables — and so the same Idempotency-Key.
			networkMode: "online",
			retry: shouldRetryMutation,
			retryDelay,
		},
		queries: {
			gcTime: DAY_MS,
			// Serve the persisted cache first, refetch when back online.
			networkMode: "offlineFirst",
			retry: shouldRetryQuery,
			retryDelay,
			staleTime: 30_000,
		},
	},
});

// Mutations paused offline, and purchases cut off by a closed app, are
// persisted with the cache; after a restart
// they have no hook attached, so these defaults replay them (same request,
// same Idempotency-Key) — only for the account that made them.
registerMutationReplay(queryClient, {
	currentUserId: () => sessionGate.whenVerified(30_000),
	keepText: (req, userId) => restorePosted(AsyncStorage, userId, req),
	send: (req, idempotencyKey) =>
		apiFetch(req.path, { body: req.body, idempotencyKey, method: req.method }),
});

/** A new build drops the old data (response shapes may have changed). */
const LIFE = { buster: APP_VERSION, maxAge: DAY_MS };

export const persister = createAsyncStoragePersister({
	deserialize: (text) => readCache(text, LIFE),
	key: "hype.query-cache.v1",
	serialize: (client) => writeCache(client),
	storage: AsyncStorage,
	throttleTime: 1000,
});

/** Live server data goes stale in seconds; there is no point persisting it. */
const NOT_PERSISTED = new Set(["/api/servers/playercount"]);

export const persistOptions = {
	...LIFE,
	dehydrateOptions: {
		// Only replayable API mutations (see registerMutationReplay).
		shouldDehydrateMutation: shouldPersistMutation,
		shouldDehydrateQuery: (query: Query) =>
			query.state.status === "success" &&
			query.queryKey[0] === "api" &&
			!NOT_PERSISTED.has(String(query.queryKey[1])),
	},
	persister,
};

/**
 * Forget every cached response, paused mutation and unsent text (sign-out /
 * account switch).
 */
export async function clearQueryCache(): Promise<void> {
	await queryClient.cancelQueries();
	queryClient.clear();
	await persister.removeClient();
	await clearDrafts(AsyncStorage).catch(() => undefined);
}

let wired = false;

/** Connect TanStack's online/focus managers to expo-network and AppState. */
export function wireReactNative(): void {
	if (wired || Platform.OS === "web") {
		return;
	}
	wired = true;
	onlineManager.setEventListener((setOnline) => {
		Network.getNetworkStateAsync()
			.then((state) => setOnline(state.isConnected !== false))
			.catch(() => undefined);
		const subscription = Network.addNetworkStateListener((state) => {
			setOnline(state.isConnected !== false);
		});
		return () => subscription.remove();
	});
	// A sign-out made offline still has to reach the server.
	const finishSignOuts = () => {
		finishOwedSignOuts().catch(() => undefined);
	};
	finishSignOuts();
	onlineManager.subscribe((online) => {
		if (online) {
			finishSignOuts();
		}
	});
	focusManager.setEventListener((setFocused) => {
		const subscription = AppState.addEventListener("change", (status) => {
			setFocused(status === "active");
		});
		return () => subscription.remove();
	});
}
