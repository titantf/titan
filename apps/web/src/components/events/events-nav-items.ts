import type { Route } from "next";

/**
 * Same names as the sidebar's Events group (`config/nav.ts`), so "Calendar"
 * always means /calendar.
 */
export const EVENTS_NAV: {
	auth?: boolean;
	href: Route;
	label: string;
	staff?: boolean;
}[] = [
	{ href: "/events", label: "Events" },
	{ auth: true, href: "/events/my", label: "My events" },
	{ auth: true, href: "/events/participated", label: "Participated" },
	{ href: "/calendar", label: "Calendar" },
	{ href: "/raids", label: "Raids" },
	{ href: "/admin/events", label: "Review", staff: true },
];
