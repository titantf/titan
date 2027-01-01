"use client";

import { useShownBalances } from "@/hooks/use-shown-balances";
import type { Me } from "@/lib/types";

import { Balances } from "./balances";
import { NotificationsBell } from "./notifications-bell";
import { UserMenu } from "./user-menu";

/**
 * Top-bar widgets for a signed-in viewer (wallet, bell, account menu). Loaded
 * with next/dynamic from TopBar, so signed-out pages never download the menu,
 * popover and avatar code (webperf-shell-first-load-js).
 */
export function SignedInActions({ me }: { me: Me }) {
	const balances = useShownBalances(me.balances);
	return (
		<>
			<Balances balances={balances} />
			<NotificationsBell unread={me.unreadNotifications} />
			<UserMenu me={me} />
		</>
	);
}
