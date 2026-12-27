// Browser-only stand-in for the "New" marks a player has seen (#2999), which
// titan.tf keeps on the account. The signed-in player has seen every setting;
// `?mock=new-settings` is one who has seen none. What they see after that is
// kept until the tab closes: the account still knows it after a reload.
import { SEEN_BADGES_PATH } from "@hype/site/lib/new-badges/account";
import { cleanSeen } from "@hype/site/lib/new-badges/store";

import { newMarksAt } from "../lib/setting-dates";
import type { SiteAnswer, SiteCall } from "./answer";
import { json, mocked, signedIn } from "./mock-base";

const KEY = "mock:seen-badges";

/** The account's list, as the viewer has it. */
export function seenBadges(): string[] {
	if (!mocked("new-settings")) {
		return newMarksAt(0, Date.now());
	}
	return cleanSeen(JSON.parse(window.sessionStorage.getItem(KEY) ?? "[]"));
}

export function mockSeen(request: SiteCall, url: URL): SiteAnswer | null {
	if (url.pathname !== SEEN_BADGES_PATH || request.method !== "PUT") {
		return null;
	}
	if (!signedIn()) {
		return json(401, { error: "Sign in first." });
	}
	const { ids } = JSON.parse(request.body ?? "{}") as { ids?: string[] };
	const all = cleanSeen([...seenBadges(), ...(ids ?? [])]);
	window.sessionStorage.setItem(KEY, JSON.stringify(all));
	return json(200, { seenBadges: all });
}
