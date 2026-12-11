"use client";

import type { ReactNode } from "react";

import { useSectionOpen } from "@/hooks/use-feature-switches";

/**
 * Renders `children` (a link, a call to action or a block about the section)
 * only while the site section at `href` is open, else `fallback` (nothing by
 * default). Nothing leads to a section a switch holds off: `/guilds` while
 * the API holds guilds off (a 404), `/servers` while no game server is
 * registered (the page still opens on its "no game server is up" lobby for
 * anyone with the address). Works in server components too: the children
 * render on the server and pass through.
 */
export function OpenSection({
	children,
	fallback = null,
	href,
}: {
	children: ReactNode;
	fallback?: ReactNode;
	href: string;
}) {
	return useSectionOpen(href) ? children : fallback;
}
