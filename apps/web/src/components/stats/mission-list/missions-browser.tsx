"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";

import { BookTotals } from "../mission-book/book-totals";
import { MISSIONS_PATH } from "../mission-path";
import type { MissionListData } from "./load-missions";
import { MissionListView, NoMissionList, useMissionList } from "./mission-list";
import type { MissionNavigate } from "./mission-toolbar";
import { missionListHref } from "./url-state";

/**
 * /missions: every MvM mission with its record, and with your own progress when
 * you are signed in. Each choice is a navigation (kept in the address, so Back
 * and Forward work), during which the old list stays, dimmed.
 */
export function MissionsBrowser({
	data: { first, state, user },
}: {
	data: MissionListData;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();
	const query = useMissionList(user, state, first);
	const navigate = useCallback<MissionNavigate>(
		(patch, { replace = false } = {}) => {
			const href = missionListHref(MISSIONS_PATH, state, patch) as Route;
			startTransition(() =>
				router[replace ? "replace" : "push"](href, { scroll: false })
			);
		},
		[router, state]
	);
	const [page = first, ...more] = query.data?.pages ?? [];
	if (!page) {
		return <NoMissionList query={query} />;
	}
	return (
		<div className="space-y-6">
			{page.own ? <BookTotals own={page.own} /> : null}
			<MissionListView
				base={MISSIONS_PATH}
				navigate={navigate}
				pages={[page, ...more]}
				pending={pending || query.isPlaceholderData}
				query={query}
				state={state}
			/>
		</div>
	);
}
