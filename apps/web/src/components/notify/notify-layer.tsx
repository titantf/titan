"use client";

/**
 * The TF2-style notices and the item-found window on every page of the site,
 * for a signed-in viewer. The site has no header bell (the phone bar and the
 * rail show the unread count), so the corner notices hang off the viewer's
 * unread count here; the admin console's bell runs its own. The widgets are a
 * separate chunk, never part of a signed-out page's first-load JS.
 */
import dynamic from "next/dynamic";

import { useMe } from "@/hooks/use-me";
import { optionalPart } from "@/lib/optional-part";

const SignedInNotices = dynamic(
	() =>
		optionalPart(import("./signed-in-notices").then((m) => m.SignedInNotices)),
	{ ssr: false }
);

export function NotifyLayer() {
	const { data: me } = useMe();
	if (!me) {
		return null;
	}
	return <SignedInNotices unread={me.unreadNotifications} />;
}
