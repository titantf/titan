import { hasRole } from "@hype/auth/role-rank";
import type { ApplicationDetail } from "@hype/contracts/admin-applications";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ApplicationDetailView } from "@/components/admin/applications/application-detail";
import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { BackLink } from "@/components/site/back-link";
import { load } from "@/components/support/server-api";
import { StaffConversation } from "@/components/support/staff-conversation";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "Application" };

/** One staff application (mod+; delete: admin) and its conversation. */
export default async function ApplicationPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole("mod", `/admin/applications/${id}`);
	const res = await load<ApplicationDetail>(`/api/admin/applications/${id}`);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<StaffPage
			title={
				res.ok ? `Application of ${res.data.applicant.name}` : "Application"
			}
		>
			<BackLink href="/admin/applications">Staff applications</BackLink>
			{res.ok ? (
				<>
					<ApplicationDetailView
						canDelete={hasRole(me.user.role, "admin")}
						id={id}
						initial={res.data}
						viewer={{ id: me.user.id, role: me.user.role ?? "user" }}
					/>
					<StaffConversation
						number={res.data.ticketNumber}
						staleKey={["admin", "applications"]}
					/>
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</StaffPage>
	);
}
