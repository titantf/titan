"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { useMe } from "@/hooks/use-me";
import { seenStore } from "@/hooks/use-new-badge";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { SeenBadgesAnswer } from "@/lib/new-badges/account";
import {
	accountSeen,
	SEEN_BADGES_PATH,
	withAccountSeen,
} from "@/lib/new-badges/account";
import { badgesOpenedBy } from "@/lib/new-badges/registry";
import type { Me } from "@/lib/types";

/** Ids sent to the account (or on their way), so no run of the sync sends one twice. */
const sending = new Set<string>();

/**
 * Keeps the seen "New" badges: opening a page marks the badges of its
 * sections as seen in this browser, and a signed-in viewer's account list and
 * this browser's list become one, so a badge that was opened anywhere is gone
 * everywhere. Renders nothing.
 */
export function SeenBadges() {
	const pathname = usePathname();
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const account = accountSeen(me);
	// A string, so the effect runs when the list changes, not on every refetch.
	const accountKey = account ? account.join(" ") : null;

	useEffect(() => {
		seenStore().mark(badgesOpenedBy(pathname));
	}, [pathname]);

	useEffect(() => {
		if (accountKey === null) {
			return;
		}
		const onAccount = accountKey ? accountKey.split(" ") : [];
		const sync = () => {
			const missing = seenStore()
				.mergeAccount(onAccount)
				.filter((id) => !sending.has(id));
			if (missing.length === 0) {
				return;
			}
			for (const id of missing) {
				sending.add(id);
			}
			api
				.put<SeenBadgesAnswer>(SEEN_BADGES_PATH, { ids: missing })
				.then((answer) => {
					queryClient.setQueryData<Me | null>(ME_QUERY_KEY, (old) =>
						withAccountSeen(old, answer.seenBadges)
					);
				})
				.catch(() => {
					// Still seen in this browser; the next change sends it again.
					for (const id of missing) {
						sending.delete(id);
					}
				});
		};
		sync();
		return seenStore().subscribe(sync);
	}, [accountKey, queryClient]);

	return null;
}
