// Maps website paths (push `data.url`, notification `href`, `hype://` deep
// links) onto the app's expo-router screens. Platform-free (bun-tested).

export type LinkTarget =
	/** An app screen (expo-router href). */
	| { path: string; type: "app" }
	/** A same-site page the app has no screen for: open it on the website. */
	| { path: string; type: "web" };

/** Where a push or link without a usable target lands. */
export const FALLBACK_PATH = "/notifications";

const OBJECT_ID = "[a-f0-9]{24}";
const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;
const NUMBER = "\\d{1,9}";

type Rule = [
	RegExp,
	(match: RegExpMatchArray, query: URLSearchParams) => string,
];

const rule = (
	pattern: string,
	to: (match: RegExpMatchArray, query: URLSearchParams) => string
): Rule => [new RegExp(`^${pattern}/?$`, "iu"), to];
const fixed = (pattern: string, to: string): Rule => rule(pattern, () => to);

/** Ordered: first match wins. Paths are matched without query/hash. */
const RULES: Rule[] = [
	fixed("", "/"),
	fixed("/home", "/"),
	// trading
	fixed("/trading", "/trades"),
	rule(`/trading/(${OBJECT_ID})`, (m) => `/trades/${m[1]}`),
	rule(`/trades/(${OBJECT_ID})`, (m) => `/trades/${m[1]}`),
	fixed("/trades", "/trades"),
	// market + inventory
	fixed("/market", "/market"),
	fixed("/market/mine", "/market/mine"),
	rule(`/market/item/(${OBJECT_ID}|${NUMBER})`, (m) => `/market/item/${m[1]}`),
	fixed("/inventory", "/inventory"),
	rule(`/inventory/(?:item/)?(${OBJECT_ID})`, (m) => `/inventory/${m[1]}`),
	// progression
	fixed("/dailies", "/progress"),
	fixed("/quests", "/progress"),
	fixed("/contracts", "/progress"),
	fixed("/battlepass(?:/[\\w-]+)?", "/progress"),
	fixed("/progress", "/progress"),
	// events
	fixed("/events", "/events"),
	rule(`/events/(${OBJECT_ID})`, (m) => `/events/${m[1]}`),
	// servers
	fixed("/servers", "/servers"),
	rule(`/servers/(${OBJECT_ID})`, (m) => `/servers/${m[1]}`),
	// casino
	fixed("/casino/giveaways", "/giveaways"),
	fixed("/giveaways", "/giveaways"),
	rule(
		`/(?:casino/)?giveaways/(${OBJECT_ID}|${NUMBER})`,
		(m) => `/giveaways/${m[1]}`
	),
	fixed("/casino/lottery(?:/history)?", "/lottery"),
	fixed("/lottery", "/lottery"),
	// forum
	fixed("/forum", "/forum"),
	rule(`/forum/(?:thread/)?(${OBJECT_ID})`, (m) => `/forum/${m[1]}`),
	// account
	fixed("/notifications", "/notifications"),
	fixed("/settings/notifications", "/settings/notifications"),
	fixed("/leaderboards(?:/overall)?", "/leaderboards"),
];

const SCHEME_RE = /^(?<scheme>[a-z][a-z0-9+.-]*):/iu;
const SAFE_PATH_RE = /^\/(?!\/)[\w\-./~%]*$/u;
const LEADING_SLASHES_RE = /^\/+/u;
const TRAILING_SLASHES_RE = /\/+$/u;

interface SplitUrl {
	path: string;
	query: URLSearchParams;
}

/**
 * Normalize any supported link shape to a same-site path + query:
 * `/x`, `https://<site>/x`, `hype://x`, `exp://host/--/x`. Returns null for
 * foreign hosts, protocol-relative URLs and unsafe paths.
 */
export function splitLink(raw: string, siteOrigin?: string): SplitUrl | null {
	const value = raw.trim();
	if (!value || value.startsWith("//")) {
		return null;
	}
	let rest = value;
	const scheme = SCHEME_RE.exec(value)?.[1]?.toLowerCase();
	if (scheme === "http" || scheme === "https") {
		let url: URL;
		try {
			url = new URL(value);
		} catch {
			return null;
		}
		if (!siteOrigin || url.origin !== new URL(siteOrigin).origin) {
			return null;
		}
		rest = `${url.pathname}${url.search}`;
	} else if (scheme === "exp" || scheme === "exps") {
		// Expo Go: exp://192.168.1.2:8081/--/trading
		const marker = value.indexOf("/--/");
		rest = marker === -1 ? "/" : value.slice(marker + 3);
	} else if (scheme) {
		// App scheme: hype://trading/… → /trading/…
		rest = `/${value.slice(scheme.length + 1).replace(LEADING_SLASHES_RE, "")}`;
	}
	const hashless = rest.split("#")[0] ?? "";
	const [pathPart = "", queryPart = ""] = hashless.split("?", 2) as [
		string?,
		string?,
	];
	const path = pathPart.startsWith("/") ? pathPart : `/${pathPart}`;
	if (!SAFE_PATH_RE.test(path) || path.includes("..")) {
		return null;
	}
	return {
		path: path.replace(TRAILING_SLASHES_RE, ""),
		query: new URLSearchParams(queryPart),
	};
}

/** Resolve a web path / deep link to an app screen, or the website as a fallback. */
export function resolveLink(raw: string, siteOrigin?: string): LinkTarget {
	const split = splitLink(raw, siteOrigin);
	if (!split) {
		return { path: FALLBACK_PATH, type: "app" };
	}
	for (const [pattern, to] of RULES) {
		const match = split.path.match(pattern);
		if (match) {
			return { path: to(match, split.query), type: "app" };
		}
	}
	const search = split.query.toString();
	return {
		path: `${split.path || "/"}${search ? `?${search}` : ""}`,
		type: "web",
	};
}

/** App route for a push payload (`data.url`, falling back to the inbox). */
export function routeForPush(data: unknown, siteOrigin?: string): LinkTarget {
	const url =
		data && typeof data === "object" && "url" in data
			? (data as { url?: unknown }).url
			: undefined;
	return typeof url === "string"
		? resolveLink(url, siteOrigin)
		: { path: FALLBACK_PATH, type: "app" };
}

/** In-app notification id carried by a push (to mark it read on open). */
export function notificationIdOf(data: unknown): string | null {
	if (!(data && typeof data === "object" && "notificationId" in data)) {
		return null;
	}
	const id = (data as { notificationId?: unknown }).notificationId;
	return typeof id === "string" && OBJECT_ID_RE.test(id) ? id : null;
}

const AUTH_RETURN_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?auth(?:[/?#]|$)/iu;

/**
 * Where an incoming system link (`hype://…`, `+native-intent`) lands: the
 * app screen, plus — for a site page the app has no screen for — the web
 * target to open on top of Home (as a push tap would), instead of dropping
 * the link on Home silently (native-deep-link-web-paths-dropped).
 * `hype://auth?code=…` belongs to the Steam auth session.
 */
export function systemLinkTarget(path: string): {
	open: LinkTarget | null;
	path: string;
} {
	if (AUTH_RETURN_RE.test(path)) {
		return { open: null, path: "/auth" };
	}
	const target = resolveLink(path);
	return target.type === "app"
		? { open: null, path: target.path }
		: { open: target, path: "/" };
}

/**
 * Links that arrive before the app can navigate (cold start): held until
 * `AppBridge` takes them.
 */
export function createLinkQueue() {
	let pending: LinkTarget[] = [];
	const listeners = new Set<() => void>();
	return {
		push(target: LinkTarget) {
			pending.push(target);
			for (const listener of listeners) {
				listener();
			}
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		take(): LinkTarget[] {
			const out = pending;
			pending = [];
			return out;
		},
	};
}

export const incomingLinks = createLinkQueue();
