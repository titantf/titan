// Service worker of browser notifications (#1532). It is registered only once
// a player turns them on, caches nothing and leaves every request alone.
// The messages are WebPushMessage of packages/contracts/src/push.ts.

const PAGE = "/notifications";
const MAX_IDS = 50;
const phone = /Android|iPhone|iPad|iPod|Mobile/u.test(self.navigator.userAgent);

const idsOf = (notification) => notification.data?.ids ?? [];

/** One at a time: each step reads what is shown before it changes it. */
let last = Promise.resolve();
function inOrder(step) {
	last = last.then(step, step);
	return last;
}

/** Show one group; a single notification with its text, several as a count. */
function display({ group, groupLabel, ids, single }, quiet) {
	const alone = ids.length < 2 ? single : undefined;
	const count = Math.max(ids.length, 1);
	const title =
		alone?.title ??
		`${count} new ${groupLabel} ${count === 1 ? "notification" : "notifications"}`;
	return self.registration.showNotification(title, {
		badge: "/brand/app/badge-96.png",
		body: alone?.body ?? (phone ? "Tap to see them." : "Click to see them."),
		data: { group, groupLabel, ids, single: alone },
		icon: "/brand/app/icon-192.png",
		renotify: !quiet,
		silent: quiet,
		tag: `titan-${group}`,
	});
}

/** A new message joins the notification of its group that is still open. */
async function show(message) {
	const open = await self.registration.getNotifications({
		tag: `titan-${message.group}`,
	});
	const ids = [...new Set([...open.flatMap(idsOf), ...message.ids])];
	await display({ ...message, ids: ids.slice(-MAX_IDS) }, false);
}

async function dropRead(notification, read) {
	const shown = idsOf(notification);
	const left = shown.filter((id) => !read.has(id));
	if (left.length === 0 && shown.length > 0) {
		notification.close();
	} else if (left.length < shown.length) {
		await display({ ...notification.data, ids: left }, true);
	}
}

/** Close what was read somewhere else; a group keeps its other ones. */
async function clear(ids) {
	const read = new Set(ids);
	const open = await self.registration.getNotifications();
	await Promise.all(open.map((shown) => dropRead(shown, read)));
}

function receive(data) {
	let message = null;
	try {
		message = data?.json() ?? null;
	} catch {
		// Not ours: shown as a plain notice below.
	}
	if (message?.kind === "clear") {
		return clear(message.ids);
	}
	// A browser ends the subscription of a push that shows nothing.
	return show(
		message?.kind === "show"
			? message
			: { group: "system", groupLabel: "Titan", ids: [] }
	);
}

const post = (path, body) =>
	fetch(path, {
		body: JSON.stringify(body),
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		method: "POST",
	});

/** The page of a notification, always on this site. */
function pageOf({ ids = [], single } = {}) {
	const { origin } = self.location;
	const path = ids.length > 1 ? `${PAGE}?unread=1` : (single?.url ?? PAGE);
	const url = new URL(path, origin);
	return url.origin === origin ? url.href : new URL(PAGE, origin).href;
}

async function openPage(data) {
	const url = pageOf(data);
	// A tab that already shows the page, never one with something else in it.
	const tabs = await self.clients.matchAll({
		includeUncontrolled: true,
		type: "window",
	});
	const tab = tabs.find((client) => client.url === url);
	await (tab ? tab.focus() : self.clients.openWindow(url));
}

/** Opening a single notification reads it; a group stays unread on its page. */
async function markRead({ ids = [], single } = {}) {
	if (single && ids.length === 1) {
		await post("/api/core/notifications/read", { ids }).catch(() => undefined);
	}
}

/** The browser replaced its subscription: tell the server the new one. */
async function renew({ newSubscription, oldSubscription }) {
	const applicationServerKey = oldSubscription?.options?.applicationServerKey;
	const next =
		newSubscription ??
		(applicationServerKey
			? await self.registration.pushManager.subscribe({
					applicationServerKey,
					userVisibleOnly: true,
				})
			: null);
	if (next) {
		const { endpoint, keys } = next.toJSON();
		await post("/api/core/web-push", { endpoint, keys, phone });
	}
}

self.addEventListener("push", (event) => {
	event.waitUntil(inOrder(() => receive(event.data)));
});

self.addEventListener("message", (event) => {
	if (event.data?.kind === "clear") {
		event.waitUntil(inOrder(() => clear(event.data.ids)));
	}
});

self.addEventListener("notificationclick", (event) => {
	const { notification } = event;
	notification.close();
	const data = notification.data ?? {};
	event.waitUntil(Promise.all([openPage(data), markRead(data)]));
});

self.addEventListener("pushsubscriptionchange", (event) => {
	event.waitUntil(renew(event).catch(() => undefined));
});
