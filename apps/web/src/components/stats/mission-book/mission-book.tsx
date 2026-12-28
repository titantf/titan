"use client";

// The MvM Book of a player on their profile (#4074): the list of missions
// (#4160) with their stars, times and chests. Its choices stay in the address,
// changed in place as the profile's tabs are.
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useMemo } from "react";

import { BookTabTop } from "@/components/inventory/book-top";
import { RememberedList } from "@/components/site/remembered-list";
import { HiddenTab } from "@/components/social/hidden-tab";
import { ApiError } from "@/lib/api-client";

import {
	MissionListView,
	NoMissionList,
	useMissionList,
} from "../mission-list/mission-list";
import type { MissionNavigate } from "../mission-list/mission-toolbar";
import { missionListHref, parseMissionList } from "../mission-list/url-state";
import { CHESTS_ABOUT } from "./book-text";
import { BookTotals, bookPercent } from "./book-totals";

const ABOUT = `Every MvM mission with chests. ${CHESTS_ABOUT}`;

const goTo = (href: string) => window.history.replaceState(null, "", href);

interface Props {
	user: string;
	/** The switch between the books of the tab. */
	views: ReactNode;
}

function Book({ user, views }: Props) {
	const base = usePathname();
	const params = useSearchParams();
	const state = useMemo(
		() => parseMissionList(Object.fromEntries(params), true),
		[params]
	);
	const query = useMissionList(user, state);
	const navigate = useCallback<MissionNavigate>(
		(patch) => goTo(missionListHref(base, state, patch)),
		[base, state]
	);
	const [first, ...more] = query.data?.pages ?? [];
	const error = query.error instanceof ApiError ? query.error : null;
	if (error?.status === 403 || error?.status === 404) {
		return <HiddenTab message={error.message} />;
	}
	if (!first?.own) {
		return (
			<div className="space-y-3">
				{views}
				<NoMissionList query={query} />
			</div>
		);
	}
	return (
		<div className="space-y-4">
			<BookTabTop about={ABOUT} percent={bookPercent(first.own.totals)}>
				{views}
			</BookTabTop>
			<BookTotals own={first.own} />
			<MissionListView
				base={base}
				navigate={navigate}
				pages={[first, ...more]}
				pending={query.isPlaceholderData}
				query={query}
				state={state}
			/>
		</div>
	);
}

/** The MvM Book of the player with this SteamID64; only the order is kept. */
export function MissionBookView({ user, views }: Props) {
	return (
		<RememberedList
			choices="sort group map mode tier waves records yours live"
			go={goTo}
			key={user}
			name="profile-mvm-missions"
			notKept="map mode tier waves records yours live"
		>
			<Book user={user} views={views} />
		</RememberedList>
	);
}
