"use client";

import { FoundItemsWatcher } from "./found-items";
import { useNoticeToasts } from "./system-notice";

/**
 * Corner notices for notifications that arrive while the site is open, and
 * the item-found window (loaded by notify-layer.tsx for a signed-in viewer).
 */
export function SignedInNotices({ unread }: { unread: number }) {
	useNoticeToasts(unread);
	return <FoundItemsWatcher unread={unread} />;
}
