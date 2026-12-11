import type { Role } from "@hype/auth/role-rank";
import { hasRole } from "@hype/auth/role-rank";
import type { Route } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getMe } from "@/lib/session";
import type { Me } from "@/lib/types";

/**
 * Server-side gate for admin pages: redirects to sign-in when signed out and
 * 404s when the role is too low (the API enforces the same rules). Uses the
 * request-cached `getMe()`, so the layout and the page share one lookup.
 * @example
 * export default async function Page() {
 *   const me = await requireAdminRole("admin", "/admin/commerce");
 * }
 */
export async function requireAdminRole(
	min: Role,
	callbackURL?: Route | string
): Promise<Me> {
	const me = await getMe();
	if (!me) {
		const back = callbackURL ?? (await requestedAdminPath());
		redirect(`/login?callbackURL=${encodeURIComponent(back)}`);
	}
	if (!hasRole(me.user.role, min)) {
		notFound();
	}
	return me;
}

/**
 * The admin page being requested (set by `proxy.ts`), so signing in from the
 * layout's redirect returns to it instead of the console home.
 */
async function requestedAdminPath(): Promise<string> {
	const path = (await headers()).get("x-request-path") ?? "";
	return path === "/admin" ||
		path.startsWith("/admin/") ||
		path.startsWith("/admin?")
		? path
		: "/admin";
}
