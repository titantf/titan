"use client";

import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";

import { useShownBalances } from "@/hooks/use-shown-balances";
import type { Me } from "@/lib/types";

import { Balances } from "./balances";
import { RailNotifications } from "./rail-notifications";
import { RailPlay } from "./rail-play";
import { UserMenu } from "./user-menu";

/** These labels fade in with the last rows of the menu. */
const LATE = { "--i": 6 } as CSSProperties;

/**
 * Bottom of the desktop rail for a signed-in viewer: wallet, Play and the
 * account row. The bell lives in the account row (#742, the launcher's
 * pattern, #547): to the right of the account button in the open rail, and
 * as an unread badge on the avatar in the closed one (rail-notifications.tsx).
 * The wallet chip sits above them and only shows in the open rail, so no
 * button moves. Pressing it opens the leather wallet beside the rail (above
 * the chip in the drawer).
 * The phone drawer shows the same block with its labels always on, without
 * the bell: the phone bar has it, beside the avatar that opens the drawer.
 * Loaded with next/dynamic from the rail (see app-sidebar.tsx).
 */
export function RailAccount({
	me,
	onNavigate,
}: {
	me: Me;
	/** The phone drawer closes itself when Play is tapped. */
	onNavigate?: () => void;
}) {
	const pathname = usePathname();
	const balances = useShownBalances(me.balances);
	// The drawer passes `onNavigate`; the rail does not.
	const drawer = onNavigate !== undefined;
	return (
		<div className="flex flex-col gap-2">
			<div className="rail-label w-64" data-quiet-balances="" style={LATE}>
				<Balances
					align={drawer ? "center" : "end"}
					balances={balances}
					className="flex w-full [&>span:not(:first-child)]:shrink-0 [&>span]:flex-auto [&>span]:gap-1 [&>span]:px-0.5"
					onNavigate={onNavigate}
					side={drawer ? "top" : "right"}
				/>
			</div>
			<RailPlay onNavigate={onNavigate} />
			{drawer ? (
				<UserMenu me={me} variant="row" />
			) : (
				<div className="relative" data-rail-account="">
					<UserMenu me={me} variant="row" />
					<RailNotifications
						pathname={pathname}
						unread={me.unreadNotifications}
					/>
				</div>
			)}
		</div>
	);
}
