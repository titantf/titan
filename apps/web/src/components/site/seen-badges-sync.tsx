"use client";

import { SEEN_BADGE_IDS_PER_CALL } from "@hype/contracts/core";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

import { useMe } from "@/hooks/use-me";
import { seenStore, useNewBadges } from "@/hooks/use-new-badge";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import {
	accountSeen,
	SEEN_BADGES_PATH,
	type SeenBadgesAnswer,
	withAccountSeen,
} from "@/lib/new-badges/account";
import { badgesOpenedBy, newBadgesAt, rowsAt } from "@/lib/new-badges/registry";
import type { Me } from "@/lib/types";

/** Ids sent to the account (or on their way), so no run of the sync sends one twice. */
const sending = new Set<string>();

/** Settings are read one after another: they are saved together. */
const SAVE_MS = 4000;
/** By now a settings page shows all its rows. */
const ROWS_MS = 8000;

/** What can still show somewhere: older ids are of no use to the account. */
const stillNew = () => new Set(newBadgesAt(0, Date.now()).map(({ id }) => id));

/**
 * Keeps the seen "New" badges: opening a page marks the badges of its
 * sections as seen in this browser, and a signed-in viewer's account list and
 * this browser's list become one, so a badge that was opened anywhere is gone
 * everywhere. Renders nothing. ./new-badge.tsx loads it after the page.
 */
export function SeenBadgesSync() {
	const pathname = usePathname();
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const fresh = useNewBadges();
	const account = accountSeen(me);
	// A string, so the effect runs when the list changes, not on every refetch.
	const accountKey = account ? account.join(" ") : null;
	const ready = fresh.size > 0;

	const mark = useEffectEvent((ids: readonly string[]) => {
		seenStore().mark(ids.filter((id) => fresh.has(id)));
	});

	useEffect(() => {
		if (!ready) {
			return;
		}
		mark(badgesOpenedBy(pathname));
		const rows = rowsAt(pathname);
		if (rows.length === 0) {
			return;
		}
		// A setting this player does not have (Discord is not linked) must not
		// keep its page marked: on a page that shows its other rows it counts as
		// seen.
		const timer = window.setTimeout(() => {
			const missing = rows.filter(
				({ anchor = "" }) => document.getElementById(anchor) === null
			);
			if (missing.length < rows.length) {
				mark(missing.map(({ id }) => id));
			}
		}, ROWS_MS);
		return () => window.clearTimeout(timer);
	}, [pathname, ready]);

	useEffect(() => {
		if (accountKey === null) {
			return;
		}
		const onAccount = accountKey ? accountKey.split(" ") : [];
		const sync = () => {
			const useful = stillNew();
			const missing = seenStore()
				.mergeAccount(onAccount)
				.filter((id) => useful.has(id) && !sending.has(id))
				.slice(0, SEEN_BADGE_IDS_PER_CALL);
			if (missing.length === 0) {
				return;
			}
			for (const id of missing) {
				sending.add(id);
			}
			api
				.put<SeenBadgesAnswer>(SEEN_BADGES_PATH, { ids: missing })
				.then((answer) => {
					// The list has changed, so the sync runs again for the rest.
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
		let timer: number | undefined;
		const stop = seenStore().subscribe(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(sync, SAVE_MS);
		});
		return () => {
			window.clearTimeout(timer);
			stop();
		};
	}, [accountKey, queryClient]);

	return null;
}
