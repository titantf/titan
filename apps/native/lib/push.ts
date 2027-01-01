// Expo push notifications: permission, Android channel, token registration
// with the API (`/api/core/push-tokens`) and local event reminders.
import { timeoutSignal } from "@hype/contracts/http-client";
import type {
	PUSH_ANDROID_CHANNEL,
	PushPlatform,
	RegisterPushTokenRequest,
	RegisterPushTokenResponse,
} from "@hype/contracts/push";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { apiFetch } from "@/lib/api";
import { finishOwedSignOuts } from "@/lib/auth-client";
import {
	badgeCount,
	type FollowedEvent,
	type PushPermissionState,
	type ReminderFailure,
	reminderChange,
	SOFT_ASK_KEY,
	shouldRegisterOnReturn,
	shouldRegisterPush,
	shouldSoftAsk,
} from "@/lib/push-state";
import { paths } from "@/lib/query-keys";
import { createSerialQueue } from "@/lib/serial";

/**
 * The contract's channel, written out: this file runs before the first screen,
 * and importing the value would run the contract's zod schemas there too. Its
 * type fails the type check when the contract changes.
 */
const ANDROID_CHANNEL: typeof PUSH_ANDROID_CHANNEL = "default";

const TOKEN_KEY = "hype.push.token";
/** Server id of this device's row (to recognise "this phone" in the list). */
const DEVICE_ID_KEY = "hype.push.device-id";
/** Set when the user removed this phone from their devices. */
const OPT_OUT_KEY = "hype.push.opted-out";
const REMINDERS_KEY = "hype.push.event-reminders";

/** `"unsupported"`: web, simulators, or a build without an EAS project id. */
export type PushPermission = PushPermissionState;

/** Last permission seen, to notice when it becomes granted. */
let lastPermission: PushPermission | null = null;
/** The last registration failed: tried again on return to the app. */
let lastTryFailed = false;

/** Show pushes as banners while the app is open too. */
export function configureNotificationHandler(): void {
	if (Platform.OS === "web") {
		return;
	}
	Notifications.setNotificationHandler({
		handleNotification: () =>
			Promise.resolve({
				shouldPlaySound: true,
				shouldSetBadge: false,
				shouldShowBanner: true,
				shouldShowList: true,
			}),
	});
}

/** The server sends every push on the `"default"` channel (Android 8+). */
export async function ensureAndroidChannel(): Promise<void> {
	if (Platform.OS !== "android") {
		return;
	}
	await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
		importance: Notifications.AndroidImportance.DEFAULT,
		name: "titan.tf",
		showBadge: true,
		vibrationPattern: [0, 200, 100, 200],
	});
}

function easProjectId(): string | null {
	const extra = Constants.expoConfig?.extra as
		| { eas?: { projectId?: string } }
		| undefined;
	return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

const pushSupported = () =>
	Platform.OS !== "web" && Device.isDevice && easProjectId() !== null;

const toPermission = (
	status: Notifications.NotificationPermissionsStatus
): PushPermission => {
	if (status.granted) {
		return "granted";
	}
	return status.canAskAgain ? "undetermined" : "denied";
};

export async function getPushPermission(): Promise<PushPermission> {
	if (!pushSupported()) {
		return "unsupported";
	}
	return toPermission(await Notifications.getPermissionsAsync());
}

/** Ask once (the OS shows its prompt only while `canAskAgain`). */
export async function requestPushPermission(): Promise<PushPermission> {
	if (!pushSupported()) {
		return "unsupported";
	}
	await ensureAndroidChannel();
	const current = await Notifications.getPermissionsAsync();
	if (current.granted || !current.canAskAgain) {
		return toPermission(current);
	}
	return toPermission(
		await Notifications.requestPermissionsAsync({
			ios: { allowAlert: true, allowBadge: true, allowSound: true },
		})
	);
}

const isOptedOut = async () =>
	(await AsyncStorage.getItem(OPT_OUT_KEY).catch(() => null)) === "1";

interface RegistrationOptions {
	deviceToken?: Notifications.DevicePushToken;
	force?: boolean;
}

/**
 * Register this device's Expo push token with the API. The endpoint is an
 * upsert, so it is called on every start, whenever the token rotates and
 * when permission is granted. Returns null when push is unavailable, not
 * permitted, or turned off for this phone (removed from the device list, here
 * or on another device) — `force` (the user turning push on here) clears that.
 *
 * `deviceToken`: the token a rotation event came with. Asking iOS for it
 * again raises the next event, without end (#2468).
 */
export async function syncPushRegistration(
	options: RegistrationOptions = {}
): Promise<RegisterPushTokenResponse | null> {
	try {
		const result = await registerDevice(options);
		lastTryFailed = false;
		return result;
	} catch (error) {
		lastTryFailed = true;
		throw error;
	}
}

async function registerDevice({
	deviceToken,
	force = false,
}: RegistrationOptions): Promise<RegisterPushTokenResponse | null> {
	const permission = await getPushPermission();
	lastPermission = permission;
	if (
		!shouldRegisterPush({ force, optedOut: await isOptedOut(), permission })
	) {
		return null;
	}
	await ensureAndroidChannel();
	const projectId = easProjectId() ?? undefined;
	const { data: token } = await Notifications.getExpoPushTokenAsync({
		projectId,
		...(deviceToken ? { devicePushToken: deviceToken } : {}),
	});
	const body: RegisterPushTokenRequest = {
		deviceName: Device.deviceName?.slice(0, 100) ?? undefined,
		platform: (Platform.OS === "ios" ? "ios" : "android") as PushPlatform,
		token,
		turnOn: force,
	};
	// The server refuses this phone while an account that signed out here
	// offline still has its session.
	await finishOwedSignOuts().catch(() => undefined);
	const result = await apiFetch<RegisterPushTokenResponse>(paths.pushTokens, {
		body,
		method: "POST",
	});
	if (result.removed) {
		await optOutThisDevice();
		return null;
	}
	await AsyncStorage.multiSet([
		[TOKEN_KEY, token],
		[DEVICE_ID_KEY, result.device.id],
	]);
	if (force) {
		await AsyncStorage.removeItem(OPT_OUT_KEY);
	}
	return result;
}

/**
 * Re-read the permission (app returned to the foreground, a prompt was
 * answered) and register the token when it just became granted, or when the
 * last try failed — instead of waiting for the next cold start. Returns the
 * registration, or null.
 */
export async function syncIfPermissionGranted(): Promise<RegisterPushTokenResponse | null> {
	const previous = lastPermission;
	const next = await getPushPermission();
	lastPermission = next;
	return shouldRegisterOnReturn({ lastTryFailed, next, previous })
		? syncPushRegistration()
		: null;
}

/** Push is turned off for this phone (it was removed from the device list). */
export const isPushOptedOut = isOptedOut;

/** True when `deviceId` is this phone's row in the device list. */
export async function isThisDevice(deviceId: string): Promise<boolean> {
	const own = await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => null);
	return own !== null && own === deviceId;
}

/**
 * The user presses Remove on a device: for this phone that is remembered
 * before the server knows, as the removal may wait for a connection and go out
 * after a restart, where nothing else would remember it. `false`: it was
 * refused.
 */
export async function markDeviceOptedOut(
	deviceId: string,
	optedOut: boolean
): Promise<void> {
	if (!(await isThisDevice(deviceId))) {
		return;
	}
	await (optedOut
		? AsyncStorage.setItem(OPT_OUT_KEY, "1")
		: AsyncStorage.removeItem(OPT_OUT_KEY)
	).catch(() => undefined);
}

/**
 * The user removed this phone from their devices: remember it, so the next
 * start does not silently register the token again.
 */
export async function optOutThisDevice(): Promise<void> {
	await AsyncStorage.multiSet([[OPT_OUT_KEY, "1"]]);
	await AsyncStorage.multiRemove([TOKEN_KEY, DEVICE_ID_KEY]);
}

/**
 * Remove this device's token from the API (before sign-out, while the
 * session still authorizes it). Throws when the DELETE failed (offline,
 * timeout…) so sign-out can fall back to `disableOsPush()`; the stored
 * token is kept in that case.
 */
export async function unregisterPushToken(): Promise<"deleted" | "none"> {
	const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
	if (!token) {
		return "none";
	}
	// Not `AbortSignal.timeout`: React Native lacks it.
	const deadline = timeoutSignal(5000);
	try {
		await apiFetch(paths.pushToken(token), {
			method: "DELETE",
			signal: deadline.signal,
		});
	} finally {
		deadline.clear();
	}
	await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined);
	return "deleted";
}

/**
 * Stop the OS delivering pushes to this install (sign-out fallback when the
 * DELETE could not reach the server). The next registration re-subscribes.
 */
export async function disableOsPush(): Promise<void> {
	if (Platform.OS === "web") {
		return;
	}
	await Notifications.unregisterForNotificationsAsync();
}

/**
 * Sign-out: nothing of the old account may stay on the device — delivered
 * notifications, its local event reminders, the device bookkeeping.
 */
export async function clearDeviceNotifications(): Promise<void> {
	if (Platform.OS !== "web") {
		await Promise.all([
			Notifications.dismissAllNotificationsAsync().catch(() => undefined),
			Notifications.cancelAllScheduledNotificationsAsync().catch(
				() => undefined
			),
		]);
	}
	await AsyncStorage.multiRemove([
		REMINDERS_KEY,
		TOKEN_KEY,
		DEVICE_ID_KEY,
		OPT_OUT_KEY,
	]);
}

/* ------------------------------ event reminders ----------------------------- */

type ReminderMap = Record<
	string,
	{
		at: string;
		notificationId: string;
		/** The start it was set for (missing in entries of older versions). */
		startAt?: string;
	}
>;

async function readReminders(): Promise<ReminderMap> {
	try {
		const raw = await AsyncStorage.getItem(REMINDERS_KEY);
		return raw ? (JSON.parse(raw) as ReminderMap) : {};
	} catch {
		return {};
	}
}

const writeReminders = (map: ReminderMap) =>
	AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(map));

/** The local reminder set for an event (null when none or already fired). */
export async function getEventReminder(
	eventId: string
): Promise<{ at: string } | null> {
	const entry = (await readReminders())[eventId];
	if (!entry || new Date(entry.at).getTime() <= Date.now()) {
		return null;
	}
	return { at: entry.at };
}

/** App icon badge = unread notifications (iOS, and Android launchers that show it). */
export async function setAppBadge(unread: number | null | undefined) {
	if (Platform.OS === "web") {
		return;
	}
	await Notifications.setBadgeCountAsync(badgeCount(unread));
}

/**
 * After sign-in: should the app offer push (once per device, while the OS
 * prompt can still be shown)? `markSoftAsked` records the answer.
 */
export async function shouldOfferPush(): Promise<boolean> {
	const asked =
		(await AsyncStorage.getItem(SOFT_ASK_KEY).catch(() => null)) === "1";
	return shouldSoftAsk({ asked, permission: await getPushPermission() });
}

export const markSoftAsked = () =>
	AsyncStorage.setItem(SOFT_ASK_KEY, "1").catch(() => undefined);

export type ReminderResult =
	{ at: Date; ok: true } | { ok: false; reason: ReminderFailure };

/**
 * Reminder changes run one at a time: two quick taps must not both schedule
 * a notification while only the last id is recorded (the other could then
 * never be cancelled).
 */
const reminderQueue = createSerialQueue();

/**
 * Schedule a local notification `minutesBefore` an event starts (works for
 * any event, independent of the server's RSVP reminder). Returns the time it
 * fires, or why not: too close, permission refused, or no local
 * notifications (web).
 */
export function scheduleEventReminder(
	event: { id: string; startAt: string; title: string },
	minutesBefore: number
): Promise<ReminderResult> {
	return reminderQueue(() => scheduleReminderNow(event, minutesBefore));
}

async function scheduleReminderNow(
	event: { id: string; startAt: string; title: string },
	minutesBefore: number
): Promise<ReminderResult> {
	if (Platform.OS === "web") {
		return { ok: false, reason: "unsupported" };
	}
	const at = new Date(
		new Date(event.startAt).getTime() - minutesBefore * 60_000
	);
	if (at.getTime() <= Date.now() + 5000) {
		return { ok: false, reason: "too-late" };
	}
	await ensureAndroidChannel();
	const permission = await Notifications.getPermissionsAsync();
	const asked = !permission.granted && permission.canAskAgain;
	const granted =
		permission.granted ||
		(asked && (await Notifications.requestPermissionsAsync()).granted);
	if (!granted) {
		return { ok: false, reason: "denied" };
	}
	if (asked) {
		// Granted from this prompt: the server can push now too.
		syncIfPermissionGranted().catch(() => undefined);
	}
	await cancelReminderNow(event.id);
	const notificationId = await Notifications.scheduleNotificationAsync({
		content: {
			body:
				minutesBefore > 0
					? `Starts in ${minutesBefore} minutes`
					: "Starting now",
			data: { type: "event.reminder.local", url: `/events/${event.id}` },
			title: event.title,
		},
		trigger: {
			channelId: ANDROID_CHANNEL,
			date: at,
			type: Notifications.SchedulableTriggerInputTypes.DATE,
		},
	});
	const map = await readReminders();
	map[event.id] = {
		at: at.toISOString(),
		notificationId,
		startAt: event.startAt,
	};
	await writeReminders(map);
	return { at, ok: true };
}

export function cancelEventReminder(eventId: string): Promise<void> {
	return reminderQueue(() => cancelReminderNow(eventId));
}

/** Events with a reminder on this phone. */
export const remindedEvents = async (): Promise<string[]> =>
	Object.keys(await readReminders());

/**
 * The reminder follows its event: it moves with the start, and goes when the
 * event is gone (`null`) or over (#2471).
 */
export function followEvent(
	eventId: string,
	event: FollowedEvent | null
): Promise<void> {
	return reminderQueue(async () => {
		const entry = (await readReminders())[eventId];
		const change = entry ? reminderChange(entry, event, Date.now()) : "keep";
		if (change === "keep") {
			return;
		}
		if (event && change !== "remove") {
			await scheduleReminderNow({ ...event, id: eventId }, change.minutes);
			return;
		}
		await cancelReminderNow(eventId);
	});
}

async function cancelReminderNow(eventId: string): Promise<void> {
	const map = await readReminders();
	const entry = map[eventId];
	if (!entry) {
		return;
	}
	await Notifications.cancelScheduledNotificationAsync(
		entry.notificationId
	).catch(() => undefined);
	delete map[eventId];
	await writeReminders(map);
}
