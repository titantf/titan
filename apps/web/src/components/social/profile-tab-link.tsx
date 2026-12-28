"use client";

import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";

import {
	PROFILE_TABS_ID,
	type ProfileTab,
	profileHref,
	profileTabHref,
} from "@/config/profile-pages";
import { isPlainClick } from "@/lib/plain-click";

/**
 * A link in a profile's header to one of its tabs. With the tabs on the page a
 * plain click opens the tab in place, like the tabs themselves; from the Staff
 * view it goes to the tab's own page.
 */
export function ProfileTabLink({
	jump = false,
	onClick,
	steamId,
	tab,
	...props
}: Omit<ComponentProps<typeof Link>, "href"> & {
	/** Also scrolls down to the tabs. */
	jump?: boolean;
	steamId: string;
	tab: ProfileTab;
}) {
	const href = jump ? profileTabHref(steamId, tab) : profileHref(steamId, tab);
	const open = (event: MouseEvent<HTMLAnchorElement>) => {
		onClick?.(event);
		const tabs = document.getElementById(PROFILE_TABS_ID);
		if (event.defaultPrevented || !tabs || !isPlainClick(event)) {
			return;
		}
		event.preventDefault();
		window.history.pushState(null, "", href);
		if (jump) {
			tabs.scrollIntoView();
		}
	};
	// The tab opens in place, so its own page is never loaded ahead.
	return (
		<Link {...props} href={href as Route} onClick={open} prefetch={false} />
	);
}
