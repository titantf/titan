import type { CursorPage } from "@hype/contracts/pagination";
import type { SubmissionRow } from "@hype/contracts/support";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { BugIcon, UserXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionTitle } from "@/components/site/section-title";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SubmissionList } from "@/components/support/cursor-list";
import {
	BugReportForm,
	PlayerReportForm,
} from "@/components/support/report-forms";
import { Guides } from "@/components/support/report-guides";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";

export const metadata: Metadata = {
	description: "Write a report on an existing issue.",
	title: "Reports",
};

export default async function ReportPage({
	searchParams,
}: {
	searchParams: Promise<{ type?: string }>;
}) {
	const { type } = await searchParams;
	const mine = await load<CursorPage<SubmissionRow>>("/api/support/reports");
	if (!mine.ok) {
		return (
			<PageContainer>
				<SupportTabs />
				<PageHeader title="Reports" />
				<SignInRequired description="Sign in with Steam to file a report." />
			</PageContainer>
		);
	}
	if (type === "player" || type === "bug") {
		return (
			<PageContainer className="max-w-3xl">
				<SupportTabs />
				<BackLink className="mb-3" href="/support/report">
					Reports
				</BackLink>
				<PageHeader
					description={
						type === "player"
							? "Do not use evidence against users other than to report them. If you forced a user to break the rules to obtain evidence, you will be banned instead."
							: "Found a bug, exploit or issue? Tell us how to reproduce it."
					}
					title={type === "player" ? "Report a player" : "Report a bug"}
				/>
				<div className="mb-6">
					<Guides identity={type === "player"} />
				</div>
				<div className="rounded-2xl bg-card p-5 md:p-6">
					{type === "player" ? <PlayerReportForm /> : <BugReportForm />}
				</div>
			</PageContainer>
		);
	}
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				description="It is our top priority to keep the servers a better place to play, and we appreciate your reports."
				title="Reports"
			/>
			<div className="mb-10 grid gap-3 sm:grid-cols-2">
				<Card size="sm">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<UserXIcon className="size-4" /> A player
						</CardTitle>
						<CardDescription>
							Report a player for cheating, griefing, harassment or other rule
							violations.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Link
							className={buttonVariants({ size: "sm" })}
							href={{ pathname: "/support/report", query: { type: "player" } }}
						>
							Report a player
						</Link>
					</CardContent>
				</Card>
				<Card size="sm">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<BugIcon className="size-4" /> A bug or exploit
						</CardTitle>
						<CardDescription>
							Report bugs, exploits or other issues on the servers or website.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href={{ pathname: "/support/report", query: { type: "bug" } }}
						>
							Report a bug
						</Link>
					</CardContent>
				</Card>
			</div>
			<section aria-labelledby="my-reports" className="space-y-4">
				<SectionTitle id="my-reports">My reports</SectionTitle>
				<SubmissionList
					empty="You haven't filed any reports yet."
					initial={mine.data}
					path="/api/support/reports"
				/>
				<p className="text-muted-foreground text-xs">
					By filing a report, you acknowledge that the information submitted is
					written to the best of your knowledge, and does not contain false or
					misleading information. Abusing a reported bug, or forcing the person
					you reported to break the rules, results in a severe penalty.
				</p>
			</section>
		</PageContainer>
	);
}
