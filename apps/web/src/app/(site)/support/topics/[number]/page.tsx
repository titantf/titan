import { hasRole } from "@hype/auth/role-rank";
import { ticketCategoryLabel } from "@hype/contracts/support";
import type { TopicDetail } from "@hype/contracts/support-topics";
import { Badge } from "@hype/ui/components/badge";
import { buttonVariants } from "@hype/ui/components/button";
import { LockIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { PageThread } from "@/components/social/page-thread";
import { ticketPath, topicPath } from "@/components/support/format";
import { TopicPosts } from "@/components/support/topic-posts";
import { TopicStaffControls } from "@/components/support/topic-staff-controls";
import { TopicWithdrawButton } from "@/components/support/topic-withdraw-button";
import { apiGetForPage } from "@/lib/api";
import { parseRouteNumber } from "@/lib/route-params";
import { describe, pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";
import { roleOf } from "@/lib/staff-role";

interface Props {
	params: Promise<{ number: string }>;
}

/** The topic, for the metadata and the page: 404 when the viewer may not. */
async function loadTopic(params: Props["params"]): Promise<TopicDetail> {
	const number = parseRouteNumber((await params).number);
	if (number === null) {
		notFound();
	}
	return await apiGetForPage<TopicDetail>(`/api/support/topics/${number}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const topic = await loadTopic(params);
	return pageMetadata({
		description: describe(topic.excerpt || topic.title),
		// One that is not public is read by its owner and staff only.
		noindex: topic.visibility !== "public",
		path: topicPath(topic.number),
		title: `${topic.title} · Support`,
	});
}

function Notice({ children }: { children: ReactNode }) {
	return (
		<div className="mb-6 flex items-start gap-2 rounded-lg bg-tint p-3 text-muted-foreground text-sm">
			<LockIcon className="mt-0.5 size-4 shrink-0" />
			<p>{children}</p>
		</div>
	);
}

/** Why a topic is not for everyone; its owner and staff see this. */
const PRIVATE_NOTES = {
	hidden:
		"Staff made this topic private. Only its owner and staff can read it.",
	withdrawn: "This topic is private. Only its owner and staff can read it.",
} as const;

/** A support ticket its owner made public (#166), with everyone's comments. */
export default async function SupportTopicPage({ params }: Props) {
	const [topic, me] = await Promise.all([loadTopic(params), getMe()]);
	const own = me?.user.id === topic.author.id;
	const staff = Boolean(me && hasRole(roleOf(me), "mod"));
	return (
		<PageContainer className="max-w-4xl">
			<JsonLd
				data={breadcrumbList([
					{ name: "Support", path: "/support" },
					{ name: "Public topics", path: "/support/topics" },
					{ name: topic.title, path: topicPath(topic.number) },
				])}
			/>
			<BackLink className="mb-3" href="/support/topics">
				Public topics
			</BackLink>
			<PageHeader
				actions={
					own ? (
						<>
							<Link
								className={buttonVariants({ size: "sm", variant: "ghost" })}
								href={ticketPath(topic.number)}
							>
								Open my ticket
							</Link>
							{topic.shared ? (
								<TopicWithdrawButton number={topic.number} />
							) : null}
						</>
					) : null
				}
				badge={
					<Badge variant="secondary">
						{ticketCategoryLabel(topic.category)}
					</Badge>
				}
				title={topic.title}
			/>
			{staff ? <TopicStaffControls topic={topic} /> : null}
			{topic.visibility === "public" ? null : (
				<Notice>{PRIVATE_NOTES[topic.visibility]}</Notice>
			)}
			{topic.visibility === "public" && topic.locked ? (
				<Notice>Staff locked this topic. Nobody can comment on it.</Notice>
			) : null}
			<TopicPosts topic={topic} />
			{topic.visibility === "public" ? (
				<section aria-labelledby="topic-comments" className="mt-6 space-y-3">
					<h2
						className="font-medium text-muted-foreground text-xs uppercase tracking-wide"
						id="topic-comments"
					>
						Comments
					</h2>
					<PageThread
						closed={topic.locked}
						id={String(topic.number)}
						type="topic"
					/>
				</section>
			) : null}
		</PageContainer>
	);
}
