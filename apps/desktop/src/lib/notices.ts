// Windows notifications (#1532). Rust shows them (src-tauri/src/notices/),
// also while this page is gone; the page has their settings and opens what a
// click on one asked for.
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import { keys } from "./keys";
import { useAccount, useEvent } from "./queries";
import { openSitePage } from "./site-pages";
import { call } from "./tauri";

/** While Windows blocks them: how soon the page sees that it no longer does. */
const BLOCKED_POLL_MS = 10_000;

/** The account's switches; nothing while signed out. */
export function useNoticeSettings() {
	const signedIn = Boolean(useAccount().data);
	const query = useQuery({
		enabled: signedIn,
		queryFn: () => call("get_notice_settings"),
		queryKey: keys.noticeSettings,
		refetchInterval: ({ state }) =>
			state.data?.blocked ? BLOCKED_POLL_MS : false,
		retry: false,
	});
	return signedIn ? query.data : undefined;
}

/**
 * Opens the page of a clicked notification: now, and at the start, since a
 * click also brings back a window that was closed to the tray.
 */
export function useNoticePage() {
	const open = useCallback(() => {
		call("take_notice_page")
			.then((path) => {
				if (path) {
					openSitePage(path);
				}
			})
			.catch(() => undefined);
	}, []);
	useEvent("notices://open", open);
	useEffect(open, [open]);
}
