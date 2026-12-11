"use client";

import { useMe } from "@/hooks/use-me";

import { othersOffRule } from "./flair-owner";

/**
 * The rule behind "Show other players' flair" (Settings, Profile flair). It
 * only matches while `data-flair-others="off"` is on <html>, so it is always
 * rendered: the server pass already has it (useMe is seeded from the
 * server's session), and switching the setting needs no re-render.
 */
export function FlairViewerStyle() {
	const { data: me } = useMe();
	const steamId = me?.user.steamId ?? me?.profile?.steamId ?? null;
	return <style>{othersOffRule(steamId)}</style>;
}
