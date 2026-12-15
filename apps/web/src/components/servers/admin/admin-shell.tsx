import type { Role } from "@hype/auth/role-rank";
import type { ReactNode } from "react";

import { requireAdminRole } from "@/components/admin/require-role";
import { PageContainer, PageHeader } from "@/components/site/page-header";

/**
 * Server-side role gate + header for /admin/servers/*. The admin sidebar
 * (config/admin-nav.ts) is the section nav.
 */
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
	await requireAdminRole(minRole);
	return (
		<PageContainer className="max-w-6xl space-y-4">
			<PageHeader description={description} title={title} />
			{children}
		</PageContainer>
	);
}
