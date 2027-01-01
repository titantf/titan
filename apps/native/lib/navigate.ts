// Navigate to a resolved link: an app screen via expo-router, or the website
// in the in-app browser for pages the app has no screen for.
import { type Href, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { siteUrl } from "@/lib/api";
import { type LinkTarget, resolveLink } from "@/lib/deep-links";
import { createRepeatCheck } from "@/lib/serial";
import { ENV } from "@/src/env";

const DOUBLE_TAP_MS = 500;
const isDoubleTap = createRepeatCheck(DOUBLE_TAP_MS);

/**
 * Open a screen on top of this one. Every `router.push` adds a screen, also
 * the second of a double tap, and Back then had to be pressed twice.
 */
export function openScreen(href: Href): void {
	if (!isDoubleTap(JSON.stringify(href))) {
		router.push(href);
	}
}

export function openTarget(target: LinkTarget): void {
	if (target.type === "web") {
		WebBrowser.openBrowserAsync(siteUrl(target.path)).catch(() => undefined);
		return;
	}
	openScreen(target.path as Href);
}

/** Open a notification `href` / push `url` (same-site path or deep link). */
export const openLink = (url: string): void =>
	openTarget(resolveLink(url, ENV.EXPO_PUBLIC_SITE_URL));
