"use client";

import type { ComponentProps } from "react";

import { announceJoin } from "@/components/servers/announce-join";

/** A link that opens the game on a server, for pages drawn on the server. */
export function JoinLink({ children, href, ...props }: ComponentProps<"a">) {
	return (
		<a {...props} href={href} onClick={announceJoin}>
			{children}
		</a>
	);
}
