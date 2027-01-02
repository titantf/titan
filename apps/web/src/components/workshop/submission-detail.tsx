"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { TrashIcon, VoteIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { workshopReviewHref } from "@/components/admin/workshop-reviews/workshop-reviews-nav";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { RelativeTime } from "@/components/site/relative-time";
import { useCloseDialog } from "@/components/site/route-dialog/context";
import { SIDE_TITLE } from "@/components/site/section-title";
import { PageThread } from "@/components/social/page-thread";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { errorMessage } from "./client";
import { ReviewActions } from "./review-actions";
import { ReviewResultAlert } from "./review-result-alert";
import { AuthorChip, TagList } from "./shared";
import { SubmissionImages } from "./submission-images";
import { SubmissionSocialPanel } from "./submission-social";
import {
	SubmissionDescription,
	SubmissionLinks,
	SubmissionPicture,
	SubmissionVideo,
	SubmittedCard,
} from "./submitted-parts";
import type { WorkshopDetail } from "./types";
import { useWorkshopDetail } from "./use-workshop-detail";

/*
 * Parts of only some submissions, each a chunk of its own (they still render
 * on the server): a designed item, where an item goes, and its way to players
 * for moderators.
 */
const SubmissionDesign = dynamic(() =>
	import("./designer/submission-design").then((m) => m.SubmissionDesign)
);
const PlacementPanel = dynamic(() =>
	import("./destination-picker").then((m) => m.PlacementPanel)
);
const PublishPanel = dynamic(
	() => import("./publish-panel").then((m) => m.PublishPanel),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);
const StaffStepNote = dynamic(
	() => import("./staff-step-note").then((m) => m.StaffStepNote),
	{ loading: () => null }
);

/* Only a mission page loads what it says about waves and servers (#1531). */
const MissionSections = dynamic(() =>
	import("./mission-detail").then((m) => m.MissionSections)
);
const MissionAside = dynamic(() =>
	import("./mission-detail").then((m) => m.MissionAside)
);

function Toolbar({
	detail,
	onChanged,
}: {
	detail: WorkshopDetail;
	onChanged: () => void;
}) {
	const router = useRouter();
	const closeDialog = useCloseDialog();
	const { data: me } = useMe();
	const { permissions, staffReviewId, submission } = detail;
	const { id } = submission;
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.delete(`/api/workshop/submissions/${id}`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Submission deleted.");
			if (closeDialog) {
				closeDialog({ refresh: true });
				return;
			}
			router.push("/workshop");
			router.refresh();
		},
	});
	const again = useMutation({
		mutationFn: () => api.post(`/api/workshop/submissions/${id}/review`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Staff vote on it again.");
			onChanged();
		},
	});
	return (
		<ReviewActions
			apiPath={`/api/workshop/submissions/${id}`}
			editHref={`/workshop/${id}/edit`}
			noun="submission"
			onChanged={onChanged}
			permissions={permissions}
		>
			{staffReviewId ? (
				<Link
					className={cn(buttonVariants({ size: "sm" }))}
					href={workshopReviewHref(staffReviewId)}
				>
					<VoteIcon />
					Staff vote
				</Link>
			) : null}
			{permissions.canReview ? (
				<Button
					busy={again.isPending}
					onClick={() => again.mutate()}
					size="sm"
					variant="outline"
				>
					<VoteIcon />
					Vote again
				</Button>
			) : null}
			{hasRole(roleOf(me), "mod") && !submission.deleted ? (
				<ReasonDialog
					confirmLabel="Delete"
					destructive
					onConfirm={(reason) => remove.mutateAsync(reason)}
					optional
					pending={remove.isPending}
					title="Delete submission"
					trigger={
						<Button aria-label="Delete" size="sm" variant="ghost">
							<TrashIcon />
						</Button>
					}
				/>
			) : null}
		</ReviewActions>
	);
}

export function SubmissionDetailView({ initial }: { initial: WorkshopDetail }) {
	const { id } = initial.submission;
	const { data: me } = useMe();
	const { detail, refresh } = useWorkshopDetail({
		id,
		initial,
		kind: "submission",
		path: `/api/workshop/submissions/${id}`,
	});
	const s = detail.submission;

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						{s.title}
					</h1>
					{s.deleted ? <Badge variant="destructive">Deleted</Badge> : null}
				</div>
				<Toolbar detail={detail} onChanged={refresh} />
			</div>
			<ReviewResultAlert
				accepted={{
					description:
						"This workshop submission has been officially accepted into Titan.",
					title: "Accepted",
				}}
				closed={{
					lead: "This workshop submission has been closed by",
					moderator: "the moderating team",
					title: "Closed",
				}}
				remarks={s.remarks}
				result={s.result}
			/>

			{/* Phones read down: what it is, its facts and file, then the comments. */}
			<div className="grid gap-x-8 gap-y-6 lg:grid-cols-[1fr_280px] lg:grid-rows-[auto_1fr]">
				<div className="min-w-0 space-y-6">
					{/* Beside the text on wide screens; screenshots or a design show it already. */}
					{s.thumbnail && !detail.images.length && !detail.design ? (
						<div className="max-w-xs lg:hidden">
							<SubmissionPicture submission={s} />
						</div>
					) : null}
					{detail.images.length ? (
						<SubmissionImages images={detail.images} />
					) : null}
					<SubmissionDescription html={s.descriptionHtml} />
					<SubmissionVideo source={s.source} />
					{detail.mission ? <MissionSections mission={detail.mission} /> : null}
					{/* The designed item: chat preview or the sound's player (Item Designer). */}
					{detail.design ? (
						<SubmissionDesign detail={detail} onChanged={refresh} />
					) : null}
					{/* Where it goes when accepted, and its price there (#1352). */}
					{s.type === "Item" ? (
						<PlacementPanel result={s.result} submissionId={id} />
					) : null}
					{/* Moderators: what a type needs before it can be sold (#1344). */}
					{s.type === "Item" && hasRole(roleOf(me), "mod") ? (
						<StaffStepNote
							canMakeItem={hasRole(roleOf(me), "root")}
							itemType={s.itemType}
							result={s.result}
							submissionId={id}
						/>
					) : null}
					{/* Moderators: how far the accepted item is on its way to players (#679). */}
					{s.type === "Item" && hasRole(roleOf(me), "mod") ? (
						<PublishPanel result={s.result} submissionId={id} />
					) : null}
					{/* Votes, favourite, "Add to collection", "In N collections". */}
					<SubmissionSocialPanel detail={detail} />
					{detail.changelogs.length ? (
						<section className="space-y-3">
							<h2 className={SIDE_TITLE}>Changelog</h2>
							<ol className="space-y-2">
								{detail.changelogs.map((c) => (
									<li className="space-y-2 rounded-2xl bg-card p-4" key={c.id}>
										<p className="font-medium text-sm">{c.title}</p>
										{c.description ? (
											<p className="text-muted-foreground text-sm">
												{c.description}
											</p>
										) : null}
										<AuthorChip
											author={c.author}
											subtitle={<RelativeTime date={c.createdAt} />}
										/>
									</li>
								))}
							</ol>
						</section>
					) : null}
				</div>
				<aside className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
					<div className="max-lg:hidden">
						<SubmissionPicture submission={s} />
					</div>
					<div className="flex flex-col items-start gap-4 rounded-2xl bg-card p-4">
						<AuthorChip
							author={s.author}
							size="default"
							subtitle={s.creator ? "Creator" : "Reuploader"}
						/>
						<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
							<dt className="text-muted-foreground">Posted</dt>
							<dd>
								<RelativeTime date={s.createdAt} />
							</dd>
							<dt className="text-muted-foreground">Updated</dt>
							<dd>
								<RelativeTime date={s.updatedAt} />
							</dd>
							<dt className="text-muted-foreground">Type</dt>
							<dd>{s.type}</dd>
							<dt className="text-muted-foreground">Views</dt>
							<dd className="tabular-nums">
								<Num value={s.views} />
							</dd>
						</dl>
					</div>
					<TagList tags={s.tags} />
					{detail.mission ? (
						<MissionAside
							id={id}
							mission={detail.mission}
							onChanged={refresh}
							own={me?.user.id === s.author.id}
							result={s.result}
						/>
					) : null}
					<SubmittedCard detail={detail} />
					<SubmissionLinks submission={s} />
				</aside>
				<div className="min-w-0">
					<PageThread closed={s.deleted} id={id} type="workshop" />
				</div>
			</div>
		</div>
	);
}
