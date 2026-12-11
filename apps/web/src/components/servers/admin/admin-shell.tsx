import type { Role } from "@hype/auth/role-rank";
import type { ReactNode } from "react";

import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";

import { AdminServersNav } from "./admin-nav";

/** Server-side role gate + header + section nav for /admin/servers/*. */
export async function AdminShell({
	title,
	description,
	minRole,
	children,
}: {
	title: string;
	description: string;
	minRole: Role;
	children: ReactNode;
}) {
	// The one admin gate: sign-in redirect when signed out, 404 below the role.
	const me = await requireAdminRole(minRole);
	return (
		<PageContainer className="max-w-6xl space-y-4">
			<PageHeader description={description} title={title} />
			<AdminServersNav role={me.user.role} />
			{children}
		</PageContainer>
	);
}
