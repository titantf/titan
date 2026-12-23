"use client";

// Profile insights (#924), the visitor's side: a profile that stays open for
// a moment counts as a view of it, and a click on one of its links as a click
// on that link. The server counts each visitor once a day and leaves out the
// owner and bots.
import { useEffect } from "react";

import { pageSource, sendCount } from "./view-source";

/** How long the profile must stay open to count. */
const DWELL_MS = 1000;

/** The clicked link of the profile: its name, or a bio link's address. */
function profileLinkOf(target: EventTarget | null): string | null {
	const link =
		target instanceof Element
			? target.closest<HTMLAnchorElement>("a[href]")
			: null;
	if (!link) {
		return null;
	}
	const named = link.dataset.profileLink;
	if (named) {
		return named;
	}
	return link.closest("[data-profile-bio]") && link.protocol.startsWith("http")
		? link.href.slice(0, 300)
		: null;
}

/** In the header of someone else's profile. Draws nothing. */
export function ProfileViewCounter({ steamId }: { steamId: string }) {
	useEffect(() => {
		const base = `/api/social/insights/profiles/${steamId}`;
		const timer = window.setTimeout(
			() => sendCount(`${base}/view`, { from: pageSource() }),
			DWELL_MS
		);
		const onClick = (event: MouseEvent) => {
			const link = profileLinkOf(event.target);
			// Right clicks only open the browser's menu.
			if (link && event.button !== 2) {
				sendCount(`${base}/link`, { link });
			}
		};
		document.addEventListener("click", onClick, true);
		document.addEventListener("auxclick", onClick, true);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("click", onClick, true);
			document.removeEventListener("auxclick", onClick, true);
		};
	}, [steamId]);
	return null;
}
