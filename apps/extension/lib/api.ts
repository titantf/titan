import { CLIENT_HEADER, clientHeaderValue } from "@hype/contracts/client";

import { DEV_SITE_URL } from "./build-config";
import { createApiClient } from "./request";
import type { NotificationSummary } from "./types";

/** Website origin; WXT_PUBLIC_SITE_URL (required by production builds). */
export const SITE_URL = new URL(
	import.meta.env.WXT_PUBLIC_SITE_URL || DEV_SITE_URL
).origin;

/** This build's version (from the manifest, i.e. package.json). */
export const EXTENSION_VERSION = browser.runtime.getManifest().version;

export const api = createApiClient({
	headers: {
		[CLIENT_HEADER]: clientHeaderValue("extension", EXTENSION_VERSION),
	},
	siteOrigin: SITE_URL,
});

export const siteUrl = (path = "/"): string => api.url(path);

/** Unread notification count, or null when signed out. */
export async function fetchUnread(): Promise<number | null> {
	const summary = await api.getOrNull<NotificationSummary>(
		"/api/core/notifications/summary"
	);
	return summary ? summary.unread : null;
}
