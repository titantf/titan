"use client";

import { NAV_LAYOUT_PATH, type NavLayouts } from "@hype/contracts/nav-layout";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";

import { useMe } from "@/hooks/use-me";
import {
	InitialNav,
	pushNav,
	readNav,
	rereadNav,
	writeNav,
} from "@/hooks/use-nav-layout";
import { api } from "@/lib/api-client";
import { type SavedNav, settleNav } from "@/lib/nav-layout";

/**
 * Signed in: brings the account's sidebar layout into this browser, or sends
 * a newer one from here (made signed out, or while the connection was down).
 */
function useNavLayoutSync() {
	const { data: me } = useMe();
	const owner = me?.user.id;
	const { data } = useQuery({
		enabled: Boolean(owner),
		queryFn: () => api.get<NavLayouts>(NAV_LAYOUT_PATH),
		queryKey: ["me", "nav-layout", owner],
		staleTime: 60_000,
	});
	useEffect(() => {
		if (!(data && owner)) {
			return;
		}
		const next = settleNav(readNav(), data.web, owner);
		if (next === "take") {
			writeNav(data.web ? { layout: data.web, owner } : null);
		} else if (next === "push") {
			pushNav(owner);
		}
	}, [data, owner]);
	useEffect(() => {
		const onVisible = () => {
			if (document.visibilityState === "visible") {
				rereadNav();
			}
		};
		document.addEventListener("visibilitychange", onVisible);
		return () => document.removeEventListener("visibilitychange", onVisible);
	}, []);
}

/** `saved`: the player's sidebar layout from the cookie, read on the server. */
export function NavLayoutProvider({
	children,
	saved,
}: {
	children: ReactNode;
	saved: SavedNav | null;
}) {
	useNavLayoutSync();
	return <InitialNav value={saved}>{children}</InitialNav>;
}
