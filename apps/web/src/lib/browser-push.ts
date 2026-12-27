/**
 * Notifications of this browser (#1532): web push through the service worker
 * `public/sw.js`, which is registered when the player turns them on, and in
 * the app on a home screen for its offline page (#528).
 * The permission question comes only from `turnOnPush`, on a click.
 */
import type { WebPushConfig } from "@hype/contracts/push";
import { MAX_SHOWN_IDS } from "@hype/contracts/push-limits";

import { api } from "@/lib/api-client";
import { type Device, isAppleMobile, isPhone } from "@/lib/phone";

const PATH = "/api/core/web-push";
const WORKER = "/sw.js";
/** The account that turned notifications on here. */
const OWNER_KEY = "titan.push.owner";
/** The account and hour this tab last refreshed the subscription in. */
const KEPT_KEY = "titan.push.kept";
const HOUR_MS = 3_600_000;
/** Signing out never waits longer than this for the browser. */
const SIGN_OUT_WAIT_MS = 1500;

export type PushState =
	/** iPhone or iPad: the site must be on the home screen first. */
	"install" | "unsupported" | "blocked" | "on" | "off";

export interface PushDevice extends Device {
	hasPush: boolean;
	standalone: boolean;
}

/** What keeps this device from asking; null when it can. */
export function pushObstacle(
	device: PushDevice
): "install" | "unsupported" | null {
	if (isAppleMobile(device) && !device.standalone) {
		return "install";
	}
	return device.hasPush ? null : "unsupported";
}

function thisDevice(): PushDevice {
	const { maxTouchPoints, userAgent } = navigator;
	return {
		hasPush:
			"serviceWorker" in navigator &&
			"PushManager" in window &&
			"Notification" in window,
		maxTouchPoints,
		standalone:
			window.matchMedia("(display-mode: standalone)").matches ||
			("standalone" in navigator && navigator.standalone === true),
		userAgent,
	};
}

/** Storage can be blocked: nothing is remembered then. */
function stored(kind: "localStorage" | "sessionStorage", key: string) {
	try {
		return window[kind].getItem(key);
	} catch {
		return null;
	}
}

function store(
	kind: "localStorage" | "sessionStorage",
	key: string,
	value: string | null
) {
	try {
		if (value === null) {
			window[kind].removeItem(key);
		} else {
			window[kind].setItem(key, value);
		}
	} catch {
		// Blocked storage.
	}
}

const registration = async (): Promise<ServiceWorkerRegistration | null> =>
	pushObstacle(thisDevice()) === null
		? ((await navigator.serviceWorker.getRegistration("/")) ?? null)
		: null;

export async function browserPushState(userId: string): Promise<PushState> {
	const obstacle = pushObstacle(thisDevice());
	if (obstacle) {
		return obstacle;
	}
	if (Notification.permission === "denied") {
		return "blocked";
	}
	const worker = await registration();
	const subscription = await worker?.pushManager.getSubscription();
	return Notification.permission === "granted" &&
		subscription &&
		stored("localStorage", OWNER_KEY) === userId
		? "on"
		: "off";
}

/** base64url → bytes. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
	const text = atob(key.replaceAll("-", "+").replaceAll("_", "/"));
	return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

/** Was this subscription made with the server's key of today? */
export function madeWith(
	subscription: Pick<PushSubscription, "options">,
	publicKey: string
): boolean {
	const made = subscription.options.applicationServerKey;
	const key = keyBytes(publicKey);
	const bytes = made ? new Uint8Array(made) : null;
	return (
		bytes?.length === key.length && bytes.every((byte, i) => byte === key[i])
	);
}

/** Subscribe (or keep the subscription) and save it for the signed-in account. */
async function subscribe(
	worker: ServiceWorkerRegistration,
	publicKey: string
): Promise<void> {
	let subscription = await worker.pushManager.getSubscription();
	if (subscription && !madeWith(subscription, publicKey)) {
		await subscription.unsubscribe();
		subscription = null;
	}
	subscription ??= await worker.pushManager.subscribe({
		applicationServerKey: keyBytes(publicKey),
		userVisibleOnly: true,
	});
	const { endpoint, keys } = subscription.toJSON();
	await api.post(PATH, { endpoint, keys, phone: isPhone(thisDevice()) });
}

/** The app on a home screen shows our own page when there is no connection. */
export async function keepOfflinePage(): Promise<void> {
	if ("serviceWorker" in navigator && thisDevice().standalone) {
		await navigator.serviceWorker.register(WORKER, { updateViaCache: "none" });
	}
}

/** On a click only: asks the browser, then subscribes. */
export async function turnOnPush(
	userId: string,
	publicKey: string
): Promise<PushState> {
	// First, while the click still counts (Safari).
	const permission = await Notification.requestPermission();
	if (permission !== "granted") {
		return browserPushState(userId);
	}
	await navigator.serviceWorker.register(WORKER, { updateViaCache: "none" });
	await subscribe(await navigator.serviceWorker.ready, publicKey);
	store("localStorage", OWNER_KEY, userId);
	return browserPushState(userId);
}

/** End this browser's subscription and close what it shows. */
async function dropPush(): Promise<string | null> {
	store("localStorage", OWNER_KEY, null);
	const worker = await registration();
	if (!worker) {
		return null;
	}
	const subscription = await worker.pushManager.getSubscription();
	const shown = await worker.getNotifications();
	for (const notification of shown) {
		notification.close();
	}
	await subscription?.unsubscribe();
	return subscription?.endpoint ?? null;
}

export async function turnOffPush(userId: string): Promise<PushState> {
	const endpoint = await dropPush();
	if (endpoint) {
		await api.post(`${PATH}/remove`, { endpoint });
	}
	return browserPushState(userId);
}

/**
 * After a sign-out: nothing of the account arrives here any more. The server
 * drops the browser with its session. Never throws and never waits long.
 */
export async function dropPushOnSignOut(): Promise<void> {
	await Promise.race([
		dropPush().catch(() => null),
		new Promise((done) => setTimeout(done, SIGN_OUT_WAIT_MS)),
	]);
}

/**
 * At most once an hour per tab, and after every sign-in: save the
 * subscription again (new session, new network, new server key, or a browser
 * that dropped it). Never asks for permission. A browser another account
 * turned on is turned off instead.
 */
export async function keepPush(
	userId: string | null,
	now = Date.now()
): Promise<void> {
	if (userId === null) {
		store("sessionStorage", KEPT_KEY, null);
		return;
	}
	const owner = stored("localStorage", OWNER_KEY);
	const kept = `${userId} ${Math.floor(now / HOUR_MS)}`;
	if (owner === null || stored("sessionStorage", KEPT_KEY) === kept) {
		return;
	}
	const worker = await registration();
	if (!worker || Notification.permission !== "granted") {
		return;
	}
	if (owner !== userId) {
		await dropPush();
		return;
	}
	const { publicKey } = await api.get<WebPushConfig>(PATH);
	if (publicKey) {
		await subscribe(worker, publicKey);
		store("sessionStorage", KEPT_KEY, kept);
	}
}

/**
 * Close the shown notifications that were read on the site or elsewhere. The
 * server says which: the page's own unread count can be older than a
 * notification that just arrived.
 */
export async function closeReadPush(): Promise<void> {
	if (stored("localStorage", OWNER_KEY) === null) {
		return;
	}
	const worker = await registration();
	const shown = (await worker?.getNotifications()) ?? [];
	const ids = shown
		.flatMap(({ data }) => (data as { ids?: string[] } | null)?.ids ?? [])
		.slice(-MAX_SHOWN_IDS);
	if (ids.length === 0) {
		return;
	}
	const { read } = await api.get<{ read: string[] }>(
		"/api/core/notifications/read-state",
		{ ids: ids.join(",") }
	);
	if (read.length > 0) {
		worker?.active?.postMessage({ ids: read, kind: "clear" });
	}
}
