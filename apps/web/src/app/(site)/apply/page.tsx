import type {
	CandidateBoard,
	StaffPosition,
} from "@hype/contracts/staff-applications";
import { STAFF_POSITIONS } from "@hype/contracts/staff-applications";
import type { SubmissionRow } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import { ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
	HowItWorks,
	RoleCards,
	SupportRulesNote,
} from "@/components/apply/apply-intro";
import { CandidateCard } from "@/components/apply/candidate-card";
import { RoleCompare } from "@/components/apply/role-compare";
import { StaffApplicationForm } from "@/components/apply/staff-application-form";
import { ROLES } from "@/components/apply/staff-roles";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SECTION_TITLE } from "@/components/site/section-title";
import { load } from "@/components/support/server-api";
import { SubmissionTable } from "@/components/support/submission-table";
import { SupportTabs } from "@/components/support/support-tabs";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Apply to be a Titan moderator, admin or Hero, compare the staff roles, and back the players you trust.",
	title: "Join the staff team",
};

interface Overview {
	canApply: boolean;
	items: SubmissionRow[];
	positions?: Record<
		StaffPosition,
		{ canApply: boolean; reason: string | null }
	>;
	reason: string | null;
}

const isPosition = (p: string | undefined): p is StaffPosition =>
	STAFF_POSITIONS.includes(p as StaffPosition);

export default async function ApplyPage({
	searchParams,
}: {
	searchParams: Promise<{ position?: string }>;
}) {
	const { position } = await searchParams;
	const [res, board, me] = await Promise.all([
		load<Overview>("/api/support/applications"),
		load<CandidateBoard>("/api/support/candidates"),
		getMe(),
	]);
	const overview = res.ok ? res.data : null;
	const positions = overview?.positions ?? null;

	const role = ROLES.find((r) => r.position === position);
	if (isPosition(position) && role && positions?.[position].canApply) {
		return (
			<PageContainer className="max-w-3xl">
				<SupportTabs />
				<BackLink className="mb-3" href="/apply">
					All positions
				</BackLink>
				<PageHeader
					description={role.focus}
					title={`${role.title} application`}
				/>
				<StaffApplicationForm
					position={position}
					steamId={me?.user.steamId ?? null}
					title={role.title}
				/>
			</PageContainer>
		);
	}

	const candidates = board.ok ? board.data.items : [];
	const top = Math.max(0, ...candidates.map((c) => c.supporters));
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				description="Titan runs on players who look after other players. Pick the role that suits you, make your case, and let the community back you."
				title="Join the staff team"
			/>
			<div className="space-y-12">
				<RoleCards positions={positions} />
				<RoleCompare />
				<section aria-labelledby="how-title" className="space-y-3">
					<h2 className={SECTION_TITLE} id="how-title">
						How it works
					</h2>
					<HowItWorks />
				</section>
				<section aria-labelledby="running-title" className="space-y-3">
					<div className="flex flex-wrap items-end justify-between gap-2">
						<h2 className={SECTION_TITLE} id="running-title">
							Running now
						</h2>
						{candidates.length > 3 ? (
							<Link
								className={buttonVariants({ size: "sm", variant: "ghost" })}
								href="/apply/candidates"
							>
								All {candidates.length} candidates <ArrowRightIcon />
							</Link>
						) : null}
					</div>
					{candidates.length > 0 ? (
						<div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
							{candidates.slice(0, 3).map((c) => (
								<CandidateCard
									candidate={c}
									key={c.id}
									meId={me?.user.id ?? null}
									top={top}
									viewer={board.ok ? board.data.viewer : null}
								/>
							))}
						</div>
					) : (
						<p className="bg-card text-muted-foreground rounded-2xl p-5 text-sm">
							Nobody is running right now. Apply, and you'll be the first name
							players see here.
						</p>
					)}
					<SupportRulesNote />
				</section>
				{overview ? (
					<section aria-labelledby="mine-title" className="space-y-3">
						<h2 className={SECTION_TITLE} id="mine-title">
							My applications
						</h2>
						<SubmissionTable
							empty="You haven't submitted any applications."
							items={overview.items}
						/>
						<p className="text-muted-foreground text-xs">
							By applying, you confirm your answers are true and accurate to the
							best of your knowledge. Every position is optional and we may turn
							down any application. Follow your application's outcome in its
							ticket.
						</p>
					</section>
				) : null}
			</div>
		</PageContainer>
	);
}
