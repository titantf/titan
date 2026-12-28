"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { useMe } from "@/hooks/use-me";
import { optionalPart } from "@/lib/optional-part";

import { useMiniChatDock } from "./use-mini-chat-dock";

// The chat itself is its own chunk, loaded only once a player pops it out.
const MiniChat = dynamic(
	() => optionalPart(import("./mini-chat").then((m) => m.MiniChat)),
	{
		ssr: false,
	}
);

/**
 * The popped-out mini chat (#1334), in the site layout so it stays open in
 * the corner on every page while the player browses, not just on the home
 * page it was popped out from. On phones it is a sheet above the phone
 * bar. Signed in only, and not on the chat and messages pages, which fill
 * the window themselves.
 */
export function CornerMiniChat() {
	const { dock } = useMiniChatDock();
	const me = useMe();
	const pathname = usePathname();
	const ownPage =
		pathname.startsWith("/chat") || pathname.startsWith("/messages");
	if (dock === "sidebar" || !me.data || ownPage) {
		return null;
	}
	return <MiniChat place="corner" />;
}
