import type { TopicDetail } from "@hype/contracts/support-topics";
import { Badge } from "@hype/ui/components/badge";
import { Card, CardContent } from "@hype/ui/components/card";
import { LifeBuoyIcon } from "lucide-react";

import { ViewerDate } from "@/components/core/viewer-date";
import { PostBody } from "@/components/social/photo-stack/post-body";

import { PersonChip } from "./person-chip";

/** Staff answer as the support team: a topic never says who wrote it. */
function SupportTeam() {
	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tint">
				<LifeBuoyIcon aria-hidden="true" className="size-4" />
			</span>
			<span className="truncate font-medium text-sm">Titan support</span>
			<Badge className="px-1.5 text-[0.6875rem]" variant="secondary">
				Staff
			</Badge>
		</div>
	);
}

/** The public messages of a support topic, oldest first (#166). */
export function TopicPosts({ topic }: { topic: TopicDetail }) {
	return (
		<div className="space-y-3">
			{topic.posts.map((post, i) => (
				<Card
					className={post.staff ? "border-foreground/20" : undefined}
					// biome-ignore lint/suspicious/noArrayIndexKey: messages have no public id, and their order never changes on the page
					key={i}
					size="sm"
				>
					<CardContent className="space-y-3">
						<div className="flex items-start justify-between gap-3">
							{post.staff ? (
								<SupportTeam />
							) : (
								<PersonChip person={topic.author} />
							)}
							<ViewerDate
								at={post.createdAt}
								className="shrink-0 text-muted-foreground text-xs"
								format="time"
							/>
						</div>
						<PostBody html={post.html} />
					</CardContent>
				</Card>
			))}
		</div>
	);
}
