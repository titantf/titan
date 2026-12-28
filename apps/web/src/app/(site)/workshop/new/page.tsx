import { DESIGNER_KINDS } from "@hype/contracts/workshop-designer";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { BrushIcon, PackageOpenIcon, SwordsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { SubmissionForm } from "@/components/workshop/submission-form";
import { NOINDEX, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	...pageMetadata({
		description:
			"Make an item or a mission for Titan's workshop, or send in something you made elsewhere.",
		path: "/workshop/new",
		title: "New Submission",
	}),
	...NOINDEX,
};

const HEADING = "font-display font-extrabold text-xl uppercase leading-tight";

/**
 * Three ways to submit: make the item in the Item Designer (open to everyone),
 * make a mission in the Mission Maker and pick it in the form below, or
 * describe something made elsewhere in that form (signed in).
 */
export default async function NewSubmissionPage() {
	const me = await getMe();
	return (
		<PageContainer className="max-w-5xl">
			<BackLink href="/workshop">Workshop</BackLink>
			<PageHeader
				description="Make an item or a mission here, or send in something you made elsewhere."
				title="New Submission"
			/>
			<div className="grid gap-4 md:grid-cols-3">
				<section className="flex flex-col gap-3 rounded-xl bg-brand/15 p-5">
					<BrushIcon aria-hidden className="size-6 text-brand-text" />
					<h2 className={HEADING}>Design it here</h2>
					<p className="text-sm">
						Name tags, titles, paints, chat lines and sounds are made in the
						Item Designer. You see and hear them as the game will, and a song is
						cut to the right length for you.
					</p>
					<p className="text-muted-foreground text-xs">
						{DESIGNER_KINDS.map((kind) => kind.label).join(", ")}.
					</p>
					<Link
						className={cn(buttonVariants(), "mt-auto w-fit")}
						href="/workshop/designer"
					>
						Open the Item Designer
					</Link>
				</section>
				<section className="flex flex-col gap-3 rounded-xl bg-card p-5">
					<SwordsIcon aria-hidden className="size-6 text-muted-foreground" />
					<h2 className={HEADING}>Make a mission</h2>
					<p className="text-sm">
						Build a Mann vs. Machine mission in the Mission Maker and save it.
						Then choose Mission in the form below and pick it.
					</p>
					<Link
						className={cn(
							buttonVariants({ variant: "outline" }),
							"mt-auto w-fit"
						)}
						href="/studio/missions"
					>
						Open the Mission Maker
					</Link>
				</section>
				<section className="flex flex-col gap-3 rounded-xl bg-card p-5">
					<PackageOpenIcon
						aria-hidden
						className="size-6 text-muted-foreground"
					/>
					<h2 className={HEADING}>Submit something made elsewhere</h2>
					<p className="text-sm">
						Weapons, maps, sprays, trails and the rest. You describe it and link
						to the files. For a spray, a sprite, a trail or a clip of a video,
						the form has a studio that makes the file for you.
					</p>
					<a
						className={cn(
							buttonVariants({ variant: "outline" }),
							"mt-auto w-fit"
						)}
						href="#submit-form"
					>
						Fill in the form below
					</a>
				</section>
			</div>
			<section
				aria-labelledby="submit-form-title"
				className="scroll-mt-20 pt-8"
				id="submit-form"
			>
				<h2 className={HEADING} id="submit-form-title">
					The submission form
				</h2>
				{me ? (
					<SubmissionForm />
				) : (
					<div className="pt-4">
						<SignInRequired
							callbackURL="/workshop/new"
							description="Sign in with Steam to submit to the workshop."
						/>
					</div>
				)}
			</section>
		</PageContainer>
	);
}
