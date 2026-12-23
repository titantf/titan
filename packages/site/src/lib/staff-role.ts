import type { Me } from "@/lib/types";

/**
 * The role your account has. `me.user.role` is "user" while two-step sign-in
 * keeps the staff tools closed (#484); the buttons stay, because pressing one
 * opens the setup or the check. Never decide with it what a page may load.
 */
export function roleOf(me: Me): string;
export function roleOf(me: Me | null | undefined): string | undefined;
export function roleOf(me: Me | null | undefined): string | undefined {
	return me ? (me.twoStep?.role ?? me.user.role) : undefined;
}

/** The viewer the menus ask about (config/nav-rules.ts); null signed out. */
export const viewerOf = (me: Me | null | undefined): { role: string } | null =>
	me ? { role: roleOf(me) } : null;
