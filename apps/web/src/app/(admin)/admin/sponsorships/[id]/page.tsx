import { hasRole } from "@hype/auth/role-rank";
import type { SponsorshipDetail } from "@hype/contracts/admin-sponsorships";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StaffPage } from "@/components/admin/kit/surface";
import { requireAdminRole } from "@/components/admin/require-role";
import { SponsorshipDetailView } from "@/components/admin/sponsorships/sponsorship-detail";
import { load } from "@/components/support/server-api";
import { StaffConversation } from "@/components/support/staff-conversation";
import { StaffDenied } from "@/components/support/staff-denied";

export const metadata: Metadata = { title: "Sponsorship" };

/**
 * One creator sponsorship (mod+; delete: admin; sponsored servers: owner) and
 * its conversation.
 */
export default async function SponsorshipPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const me = await requireAdminRole("mod", `/admin/sponsorships/${id}`);
	const res = await load<SponsorshipDetail>(`/api/admin/sponsorships/${id}`);
	if (!res.ok && res.status === 404) {
		notFound();
	}
	return (
		<StaffPage
			title={res.ok ? `Sponsorship of ${res.data.sponsor.name}` : "Sponsorship"}
		>
			<Link
				className={buttonVariants({
					className: "-ml-2 w-fit",
					size: "sm",
					variant: "ghost",
				})}
				href="/admin/sponsorships"
			>
				<ArrowLeftIcon /> Creator videos
			</Link>
			{res.ok ? (
				<>
					<SponsorshipDetailView
						canDelete={hasRole(me.user.role, "admin")}
						id={id}
						initial={res.data}
						isOwner={hasRole(me.user.role, "root")}
					/>
					<StaffConversation
						number={res.data.ticketNumber}
						staleKey={["admin", "sponsorships"]}
					/>
				</>
			) : (
				<StaffDenied status={res.status} />
			)}
		</StaffPage>
	);
}
