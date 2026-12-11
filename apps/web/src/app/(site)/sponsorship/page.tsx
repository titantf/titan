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
import { CheckIcon, ClapperboardIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SectionTitle, SIDE_TITLE } from "@/components/site/section-title";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SubmissionList } from "@/components/support/cursor-list";
import { load } from "@/components/support/server-api";
import { YoutubeSponsorshipForm } from "@/components/support/sponsorship-form";
import { SupportTabs } from "@/components/support/support-tabs";

export const metadata: Metadata = {
	description: "Get rewarded for publishing videos about our servers.",
	title: "Sponsorship",
};

const REQUIREMENTS = [
	"Content must be gameplay, commentary, showcases or promotions of our servers or website",
	"At least 6 minutes long",
	"Recorded and published by you on your own YouTube channel",
	"A link to our server list at the top of the video description",
	"Created after September 27, 2018 but not more than 2 weeks ago",
	"Must not have been submitted for a sponsorship request before",
];

const RATES: { ok: boolean; title: string; text: string }[] = [
	{
		ok: false,
		text: "Sorry, we are not sponsoring this.",
		title: "Less than 100 subscribers",
	},
	{
		ok: true,
		text: "2 gems per view with commentary, 1 without",
		title: "More than 100 subscribers",
	},
	{
		ok: true,
		text: "3 gems per view with commentary, 2 without",
		title: "More than 1,000 subscribers",
	},
];

export default async function SponsorshipPage({
	searchParams,
}: {
	searchParams: Promise<{ youtube?: string }>;
}) {
	const { youtube } = await searchParams;
	const mine = await load<CursorPage<SubmissionRow>>(
		"/api/support/sponsorships"
	);
	if (!mine.ok) {
		return (
			<PageContainer>
				<SupportTabs />
				<PageHeader title="Sponsorship" />
				<SignInRequired description="Sign in with Steam to request a sponsorship." />
			</PageContainer>
		);
	}
	if (youtube !== undefined) {
		return (
			<PageContainer className="max-w-3xl">
				<SupportTabs />
				<BackLink className="mb-3" href="/sponsorship">
					Sponsorship
				</BackLink>
				<PageHeader
					description="Claim your sponsorship reward by submitting a video you created, no later than 2 weeks after its publish date. The number of views it currently has determines the reward. Each video has only 1 payout."
					title="YouTube sponsorship"
				/>
				<div className="mb-6 grid gap-3 md:grid-cols-2">
					<div className="bg-card space-y-3 rounded-2xl p-5">
						<h2 className={SIDE_TITLE}>Requirements</h2>
						<ul className="text-muted-foreground space-y-1.5 text-sm">
							{REQUIREMENTS.map((r) => (
								<li className="flex gap-2" key={r}>
									<CheckIcon className="text-foreground mt-0.5 size-4 shrink-0" />
									{r}
								</li>
							))}
						</ul>
					</div>
					<div className="bg-card space-y-3 rounded-2xl p-5">
						<h2 className={SIDE_TITLE}>Rates</h2>
						<ul className="space-y-2 text-sm">
							{RATES.map((r) => (
								<li className="flex gap-2" key={r.title}>
									{r.ok ? (
										<CheckIcon className="mt-0.5 size-4 shrink-0" />
									) : (
										<XIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
									)}
									<div>
										<div className="font-medium">{r.title}</div>
										<div className="text-muted-foreground">{r.text}</div>
									</div>
								</li>
							))}
						</ul>
					</div>
				</div>
				<div className="bg-card rounded-2xl p-5 md:p-6">
					<YoutubeSponsorshipForm />
				</div>
			</PageContainer>
		);
	}
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				description="Get paid in gems for videos you make on our servers."
				title="Sponsorship"
			/>
			<div className="mb-10 grid gap-3 md:grid-cols-2">
				<Card size="sm">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<ClapperboardIcon className="size-4" /> YouTube
						</CardTitle>
						<CardDescription>
							Get paid in gems for publishing YouTube gameplay videos on our
							servers.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<Link
							className={buttonVariants({ size: "sm" })}
							href={{ pathname: "/sponsorship", query: { youtube: "1" } }}
						>
							Request a sponsorship
						</Link>
					</CardContent>
				</Card>
			</div>
			<section aria-labelledby="my-sponsorships" className="space-y-4">
				<SectionTitle id="my-sponsorships">My sponsorships</SectionTitle>
				<SubmissionList
					empty="You haven't requested any sponsorships."
					initial={mine.data}
					path="/api/support/sponsorships"
				/>
				<p className="text-muted-foreground text-xs">
					The number of views the submitted video currently has determines the
					reward you will receive. Each video only has 1 payout. Thank you for
					playing on our servers, and supporting us!
				</p>
			</section>
		</PageContainer>
	);
}
