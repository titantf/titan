"use client";

import { hasRole } from "@hype/auth/role-rank";

import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";

/** Signed-in state + forum permissions derived from the session role. */
export function useForumViewer() {
	const { data: me, isLoading } = useMe();
	const role = roleOf(me) ?? "user";
	return {
		isAdmin: Boolean(me) && hasRole(role, "admin"),
		isLoading,
		isMod: Boolean(me) && hasRole(role, "mod"),
		me: me ?? null,
	};
}
