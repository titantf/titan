// Navigate to a resolved link: an app screen via expo-router, or the website
// in the in-app browser for pages the app has no screen for.
import type { Href } from "expo-router";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { siteUrl } from "@/lib/api";
import type { LinkTarget } from "@/lib/deep-links";
import { resolveLink } from "@/lib/deep-links";
import { ENV } from "@/src/env";

export function openTarget(target: LinkTarget): void {
	if (target.type === "web") {
		WebBrowser.openBrowserAsync(siteUrl(target.path)).catch(() => undefined);
		return;
	}
	router.push(target.path as Href);
}

/** Open a notification `href` / push `url` (same-site path or deep link). */
export const openLink = (url: string): void =>
	openTarget(resolveLink(url, ENV.EXPO_PUBLIC_SITE_URL));
