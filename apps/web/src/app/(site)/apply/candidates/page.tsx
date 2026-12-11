import type {
	CandidateBoard,
	StaffPosition,
} from "@hype/contracts/staff-applications";
import {
	STAFF_POSITIONS,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Metadata, Route } from "next";
import Link from "next/link";

import { SupportRulesNote } from "@/components/apply/apply-intro";
import { CandidateCard } from "@/components/apply/candidate-card";
import { ROLES } from "@/components/apply/staff-roles";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Players running for Titan moderator, admin and Hero. Back the ones you trust.",
	title: "Staff candidates",
};

export default async function CandidatesPage({
	searchParams,
}: {
	searchParams: Promise<{ position?: string }>;
}) {
	const { position: raw } = await searchParams;
	const position = STAFF_POSITIONS.includes(raw as StaffPosition)
		? (raw as StaffPosition)
		: undefined;
	const [board, me] = await Promise.all([
		load<CandidateBoard>(
			"/api/support/candidates",
			position ? { position } : undefined
		),
		getMe(),
	]);
	const items = board.ok ? board.data.items : [];
	const viewer = board.ok ? board.data.viewer : null;
	const top = Math.max(0, ...items.map((c) => c.supporters));
	const filters: { href: Route; label: string; on: boolean }[] = [
		{ href: "/apply/candidates" as Route, label: "Everyone", on: !position },
		...ROLES.map((r) => ({
			href: `/apply/candidates?position=${r.position}` as Route,
			label: r.plural,
			on: position === r.position,
		})),
	];
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				actions={
					<Link className={buttonVariants({ variant: "ghost" })} href="/apply">
						Run for staff
					</Link>
				}
				description="These players want to look after Titan. Back the ones you trust, or tell staff privately if something worries you. Staff make the final call."
				title="Staff candidates"
			/>
			<nav aria-label="Filter by role" className="mb-4 flex flex-wrap gap-1.5">
				{filters.map((f) => (
					<Link
						aria-current={f.on ? "page" : undefined}
						className={cn(
							"rounded-full px-3 py-1.5 text-sm transition-colors",
							f.on
								? "bg-foreground text-background"
								: "bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground"
						)}
						href={f.href}
						key={f.label}
					>
						{f.label}
					</Link>
				))}
			</nav>
			{viewer ? (
				<p className="mb-4 text-muted-foreground text-sm">
					{viewer.canSupport
						? `You're backing ${viewer.activeSupports} of the ${SUPPORT_RULES.maxActiveSupports} candidates you can back at once.`
						: viewer.reason}
				</p>
			) : null}
			{items.length > 0 ? (
				<div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
					{items.map((c) => (
						<CandidateCard
							candidate={c}
							key={c.id}
							meId={me?.user.id ?? null}
							top={top}
							viewer={viewer}
						/>
					))}
				</div>
			) : (
				<p className="rounded-2xl bg-tint p-5 text-muted-foreground text-sm">
					Nobody is running right now.{" "}
					<Link className="font-medium text-foreground underline" href="/apply">
						Be the first.
					</Link>
				</p>
			)}
			<div className="mt-6">
				<SupportRulesNote />
			</div>
		</PageContainer>
	);
}
