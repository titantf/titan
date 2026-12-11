"use client";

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
	return (
		<>
			<Balances balances={me.balances} />
			<NotificationsBell unread={me.unreadNotifications} />
			<UserMenu me={me} />
		</>
	);
}
