"use client";

import { hasRole } from "@hype/auth/role-rank";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { linkTargetProps } from "@hype/contracts/own-site";
import { Badge } from "@hype/ui/components/badge";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { DownloadIcon, ExternalLinkIcon, TrashIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { Num } from "@/components/core/num";
import { Prose } from "@/components/site/prose";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { linkKind } from "@/lib/file-progress";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { CommentsSection, errorMessage, ReasonDialog } from "./client";
import { DefaultThumbnail } from "./default-thumbnail";
import { SubmissionDesign } from "./designer/submission-design";
import { PlacementPanel } from "./destination-picker";
import { ItemPreviewCard } from "./item-preview";
import { PublishPanel } from "./publish-panel";
import { ReviewActions } from "./review-actions";
import { ReviewResultAlert } from "./review-result-alert";
import { AuthorChip, TagList } from "./shared";
import { SubmissionImages } from "./submission-images";
import { SubmissionSocialPanel } from "./submission-social";
import type { WorkshopDetail } from "./types";
import { useWorkshopDetail } from "./use-workshop-detail";

/* Only a mission page loads what it says about waves and servers (#1531). */
const MissionSections = dynamic(() =>
	import("./mission-detail").then((m) => m.MissionSections)
);
const MissionAside = dynamic(() =>
	import("./mission-detail").then((m) => m.MissionAside)
);

const STAT_COLOR = /color:\s*(\w+)/iu;

function statClass(type: string): string {
	const color = STAT_COLOR.exec(type)?.[1]?.toLowerCase();
	if (color === "red") {
		return "text-destructive";
	}
	if (color === "blue") {
		return "text-sky-500";
	}
	return "text-foreground";
}

/** The author's file link: a file, or a page (a cloud drive) that has it. */
function FileButton({ href }: { href: string }) {
	const file = linkKind(href) === "link" ? null : { href };
	return (
		<>
			<a
				className={cn(buttonVariants())}
				href={href}
				onClick={file ? fileClick(file) : undefined}
				{...linkTargetProps(href)}
			>
				<DownloadIcon />
				Download file
			</a>
			{file ? <DownloadStatus file={file} /> : null}
		</>
	);
}

function Toolbar({
	detail,
	onChanged,
}: {
	detail: WorkshopDetail;
	onChanged: () => void;
}) {
	const router = useRouter();
	const { data: me } = useMe();
	const { mission, submission } = detail;
	// Staff turn a waiting mission down in its review, next to "accept".
	const permissions = mission?.canReview
		? { ...detail.permissions, canClose: false }
		: detail.permissions;
	const { id } = submission;
	const remove = useMutation({
		mutationFn: (reason: string) =>
			api.delete(`/api/workshop/submissions/${id}`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Submission deleted.");
			router.push("/workshop");
			router.refresh();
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
			{hasRole(roleOf(me), "mod") && !submission.deleted ? (
				<ReasonDialog
					confirmLabel="Delete"
					onConfirm={(reason) => remove.mutate(reason)}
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

function ItemCard({ detail }: { detail: WorkshopDetail }) {
	const s = detail.submission;
	// A designed item (tag, dye, chat line, sound) shows its card and its
	// preview in the main column: ./designer/submission-design. A mission says
	// what it is in ./mission-detail.
	if (detail.design || detail.mission) {
		return null;
	}
	if (s.type === "Item") {
		return (
			<ItemPreviewCard
				caption={itemTypeName(s.itemType)}
				description={s.itemDescription}
				image={s.itemImage}
				name={s.itemName}
				price={s.itemPrice > 0 ? s.itemPrice : undefined}
				rarity={s.itemRarity}
			/>
		);
	}
	if (s.type === "Weapon") {
		return (
			<div className="space-y-3">
				<ItemPreviewCard
					caption={[s.weaponSlot, s.weaponClass.join(", ")]
						.filter(Boolean)
						.join(" · ")}
					description={s.weaponDescription}
					image={s.weaponImage}
					name={s.weaponName}
					rarity={s.weaponRarity}
				/>
				{detail.stats.length ? (
					<ul className="space-y-1 text-sm">
						{detail.stats.map((st) => (
							<li className={statClass(st.type)} key={st.id}>
								{st.description}
							</li>
						))}
					</ul>
				) : null}
			</div>
		);
	}
	const types = [...s.mapTypes, ...s.missionTypes];
	return types.length ? <TagList tags={types} /> : null;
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

			<div className="grid gap-8 lg:grid-cols-[1fr_280px]">
				<div className="min-w-0 space-y-6">
					{detail.images.length ? (
						<SubmissionImages images={detail.images} />
					) : null}
					<section className="space-y-2">
						<h2 className={SIDE_TITLE}>Description</h2>
						{s.descriptionHtml ? (
							<Prose html={s.descriptionHtml} />
						) : (
							<p className="text-muted-foreground text-sm">
								The author has not written a description.
							</p>
						)}
					</section>
					{detail.mission ? <MissionSections mission={detail.mission} /> : null}
					{/* The designed item: chat preview or the sound's player (Item Designer). */}
					<SubmissionDesign detail={detail} onChanged={refresh} />
					{/* Where it goes when accepted, and its price there (#1352). */}
					{s.type === "Item" ? (
						<PlacementPanel result={s.result} submissionId={id} />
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
					<CommentsSection
						count={detail.commentCount}
						onPosted={refresh}
						path={`/api/workshop/submissions/${id}/comments`}
					/>
				</div>
				<aside className="space-y-4">
					{s.thumbnail ? (
						// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
						<img
							alt=""
							className="aspect-square w-full rounded-2xl bg-card object-cover"
							height={280}
							src={s.thumbnail}
							width={280}
						/>
					) : (
						<div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-card">
							<DefaultThumbnail label={s.type} title={s.title} />
						</div>
					)}
					<div className="space-y-4 rounded-2xl bg-card p-4">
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
					<ItemCard detail={detail} />
					<div className="grid gap-2">
						{s.file ? <FileButton href={s.file} /> : null}
						{s.source ? (
							<a
								className={cn(buttonVariants({ variant: "outline" }))}
								href={s.source}
								rel="nofollow noopener noreferrer"
								target="_blank"
							>
								<ExternalLinkIcon />
								Original source
							</a>
						) : null}
					</div>
				</aside>
			</div>
		</div>
	);
}
