import type { EventDetail } from "@hype/contracts/events";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useToast } from "heroui-native/toast";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { useApi } from "@/hooks/use-api";
import { useLiveStream } from "@/hooks/use-live";
import { useSessionGate } from "@/hooks/use-me";
import { apiFetch, isNotFound } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import {
	incomingLinks,
	notificationIdOf,
	routeForPush,
} from "@/lib/deep-links";
import { showAlert } from "@/lib/dialog";
import { onReplayOutcome, replayCopy } from "@/lib/mutations";
import { openTarget } from "@/lib/navigate";
import {
	clearDeviceNotifications,
	configureNotificationHandler,
	followEvent,
	markSoftAsked,
	remindedEvents,
	requestPushPermission,
	setAppBadge,
	shouldOfferPush,
	syncIfPermissionGranted,
	syncPushRegistration,
} from "@/lib/push";
import { createPendingReads, keysForPush } from "@/lib/push-state";
import { clearQueryCache } from "@/lib/query-client";
import { keys, paths } from "@/lib/query-keys";
import { claimCacheOwner } from "@/lib/session-gate";
import { sessionGate } from "@/lib/session-store";
import type { Me } from "@/lib/types";
import { ENV } from "@/src/env";

configureNotificationHandler();

/**
 * expo-notifications has no last-response API on web (the hook throws
 * UnavailabilityError in a layout effect, crashing every route).
 */
const useLastNotificationResponse =
	Platform.OS === "web"
		? (): Notifications.NotificationResponse | null | undefined => null
		: Notifications.useLastNotificationResponse;

/** Another account takes over this phone: nothing of the last one stays. */
const clearLastAccount = async () => {
	await clearDeviceNotifications().catch(() => undefined);
	await clearQueryCache();
};

/**
 * Keeps the persisted cache scoped to one account. Once the cache is
 * restored and the session known, the signed-in account claims the cache:
 * if another account owns it — whatever happened in between (sign-out,
 * expiry, a revoke from the web) — it is cleared, paused mutations included,
 * before any screen reads it. Only then is the user "signed in" for screens
 * (`useUserId`) and restored offline mutations resumed.
 */
async function claimSession(input: {
	isActive: () => boolean;
	previous: string | null | undefined;
	queryClient: QueryClient;
	resumed: { current: boolean };
	userId: string;
}): Promise<void> {
	const { queryClient, resumed, userId } = input;
	let cleared: boolean;
	try {
		cleared = await claimCacheOwner(userId, AsyncStorage, clearLastAccount);
	} catch {
		// Owner unknown: never show another account's data.
		await clearQueryCache();
		cleared = true;
	}
	if (!input.isActive()) {
		return;
	}
	sessionGate.setVerifiedUser(userId);
	if (!cleared && input.previous === null) {
		// Signed in again: refresh what was cached while signed out.
		queryClient.invalidateQueries().catch(() => undefined);
	}
	if (!resumed.current) {
		resumed.current = true;
		// Mutations paused offline in an earlier session (same account).
		queryClient.resumePausedMutations().catch(() => undefined);
	}
}

function useCacheOwner(queryClient: QueryClient) {
	const { data: session, isPending } = authClient.useSession();
	const sessionUserId = session?.user.id ?? null;
	const gate = useSessionGate();
	const resumed = useRef(false);
	useEffect(() => {
		if (!gate.restored) {
			return;
		}
		if (sessionUserId === null) {
			if (!isPending) {
				// Signed out (or expired): keep the cache and its owner, so the
				// same account finds its offline data again — any other is
				// cleared when it signs in.
				sessionGate.setVerifiedUser(null);
			}
			return;
		}
		if (gate.verifiedUserId === sessionUserId) {
			return;
		}
		let active = true;
		claimSession({
			isActive: () => active,
			previous: gate.verifiedUserId,
			queryClient,
			resumed,
			userId: sessionUserId,
		}).catch(() => undefined);
		return () => {
			active = false;
		};
	}, [
		gate.restored,
		gate.verifiedUserId,
		isPending,
		queryClient,
		sessionUserId,
	]);
}

/**
 * Register the push token on every start / sign-in, whenever it rotates, and
 * as soon as permission is granted (returning from the Settings app). A try
 * that failed is made again on return to the app.
 */
function usePushRegistration(userId: string | null, queryClient: QueryClient) {
	useEffect(() => {
		if (!userId || Platform.OS === "web") {
			return;
		}
		const refreshDevices = () =>
			queryClient.invalidateQueries({ queryKey: keys.pushTokens() });
		syncPushRegistration()
			.then((result) => (result ? refreshDevices() : undefined))
			.catch(() => undefined);
		const tokenSub = Notifications.addPushTokenListener((deviceToken) => {
			syncPushRegistration({ deviceToken }).catch(() => undefined);
		});
		const appStateSub = AppState.addEventListener("change", (status) => {
			if (status !== "active") {
				return;
			}
			syncIfPermissionGranted()
				.then((result) => (result ? refreshDevices() : undefined))
				.catch(() => undefined);
		});
		return () => {
			tokenSub.remove();
			appStateSub.remove();
		};
	}, [queryClient, userId]);
}

/**
 * Tapping a push (cold start or running) opens its screen right away and
 * marks it read once a user is signed in — on a cold start the session is
 * still loading when the tap is handled, so the read is queued until then.
 */
function useNotificationRouting(
	userId: string | null,
	queryClient: QueryClient
) {
	const response = useLastNotificationResponse();
	const handled = useRef(new Set<string>());
	const pendingReads = useRef(createPendingReads());
	/** Bumped when a tap queues a read, so the flush below runs again. */
	const [queued, setQueued] = useState(0);

	useEffect(() => {
		if (
			!response ||
			response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER
		) {
			return;
		}
		// Summary pushes share one identifier: the time tells them apart.
		const { date, request } = response.notification;
		const id = `${request.identifier}:${date}`;
		if (handled.current.has(id)) {
			return;
		}
		handled.current.add(id);
		const data: unknown = request.content.data;
		const notificationId = notificationIdOf(data);
		if (notificationId) {
			// Flushed by the effect below (now, or once signed in).
			pendingReads.current.add(notificationId);
			setQueued((n) => n + 1);
		}
		openTarget(routeForPush(data, ENV.EXPO_PUBLIC_SITE_URL));
		Notifications.clearLastNotificationResponse();
	}, [response]);

	useEffect(() => {
		if (!userId || queued === 0) {
			return;
		}
		pendingReads.current
			.flush(async (ids) => {
				await apiFetch(paths.notificationsRead, {
					body: { ids },
					method: "POST",
				});
			})
			.then((sent) =>
				sent > 0
					? Promise.all([
							queryClient.invalidateQueries({
								queryKey: keys.notifications(),
							}),
							queryClient.invalidateQueries({ queryKey: keys.me() }),
						])
					: undefined
			)
			.catch(() => undefined);
	}, [queryClient, userId, queued]);
}

/**
 * A push received while the app is open: refresh what it changed (inbox,
 * unread count, trades…) instead of waiting for the next navigation.
 */
function useForegroundPushes(userId: string | null, queryClient: QueryClient) {
	useEffect(() => {
		if (!userId || Platform.OS === "web") {
			return;
		}
		const sub = Notifications.addNotificationReceivedListener(
			(notification) => {
				for (const queryKey of keysForPush(notification.request.content.data)) {
					queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
				}
			}
		);
		return () => sub.remove();
	}, [queryClient, userId]);
}

/** Compare the event reminders on this phone with their events (#2471). */
async function followReminders(queryClient: QueryClient): Promise<void> {
	const ids = await remindedEvents();
	await Promise.all(
		ids.map(async (id) => {
			try {
				const { event } = await queryClient.fetchQuery({
					queryFn: ({ signal }) =>
						apiFetch<EventDetail>(paths.event(id), { signal }),
					queryKey: keys.event(id),
					retry: false,
					staleTime: 60_000,
				});
				await followEvent(id, event);
			} catch (error) {
				// Unreachable: the reminder stays as it is.
				if (isNotFound(error)) {
					await followEvent(id, null);
				}
			}
		})
	);
}

/** Event reminders follow their events: at start and on return to the app. */
function useReminderSync(queryClient: QueryClient) {
	useEffect(() => {
		if (Platform.OS === "web") {
			return;
		}
		const follow = () => {
			followReminders(queryClient).catch(() => undefined);
		};
		follow();
		const sub = AppState.addEventListener("change", (status) => {
			if (status === "active") {
				follow();
			}
		});
		return () => sub.remove();
	}, [queryClient]);
}

/** App icon badge = unread notifications (follows `/me`, also after mark-all-read). */
function useBadge(userId: string | null) {
	const me = useApi<Me>(userId ? paths.me : null);
	const unread = userId ? (me.data?.unreadNotifications ?? null) : 0;
	useEffect(() => {
		if (unread === null) {
			return;
		}
		setAppBadge(unread).catch(() => undefined);
	}, [unread]);
}

/**
 * Offer push once after sign-in (trades, seeding, event reminders) while the
 * OS prompt can still be shown — before, it was only reachable from
 * Me → Push notification settings.
 */
function usePushSoftAsk(userId: string | null, queryClient: QueryClient) {
	useEffect(() => {
		if (!userId || Platform.OS === "web") {
			return;
		}
		let active = true;
		const turnOn = async () => {
			if ((await requestPushPermission()) !== "granted") {
				return;
			}
			await syncPushRegistration({ force: true });
			await queryClient.invalidateQueries({ queryKey: keys.pushTokens() });
		};
		const offer = async () => {
			if (!((await shouldOfferPush()) && active)) {
				return;
			}
			await markSoftAsked();
			showAlert(
				"Get notified?",
				"Trade offers, servers you follow starting to seed and event reminders. You can change this any time in Me → Push notification settings.",
				[
					{ style: "cancel", text: "Not now" },
					{
						onPress: () => {
							turnOn().catch(() => undefined);
						},
						text: "Turn on",
					},
				]
			);
		};
		offer().catch(() => undefined);
		return () => {
			active = false;
		};
	}, [queryClient, userId]);
}

/**
 * `hype://` links to site pages without a screen (`+native-intent` opened
 * Home): open the page in the in-app browser, as a push tap would.
 */
function useIncomingWebLinks() {
	useEffect(() => {
		const drain = () => {
			for (const target of incomingLinks.take()) {
				openTarget(target);
			}
		};
		drain();
		return incomingLinks.subscribe(drain);
	}, []);
}

/**
 * Toast the outcome of actions queued offline or cut off in an earlier
 * session and replayed after the restart: they have no screen left to report
 * to.
 */
function useReplayToasts() {
	const { toast } = useToast();
	useEffect(
		() =>
			onReplayOutcome((outcome) => {
				const label = replayCopy(outcome);
				AccessibilityInfo.announceForAccessibility(label);
				const failed = outcome.unconfirmed ? "warning" : "danger";
				toast.show({ label, variant: outcome.ok ? "success" : failed });
			}),
		[toast]
	);
}

/** Session, push, live stream and deep-link side effects that live for the app's lifetime. */
export function AppBridge() {
	const queryClient = useQueryClient();
	useCacheOwner(queryClient);
	const gate = useSessionGate();
	const userId = gate.verifiedUserId ?? null;
	usePushRegistration(userId, queryClient);
	useNotificationRouting(userId, queryClient);
	useForegroundPushes(userId, queryClient);
	useReminderSync(queryClient);
	useLiveStream(gate.verifiedUserId);
	useBadge(userId);
	usePushSoftAsk(userId, queryClient);
	useIncomingWebLinks();
	useReplayToasts();
	return null;
}
