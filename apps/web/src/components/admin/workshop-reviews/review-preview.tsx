"use client";

// What a staff vote is about, drawn with the parts its own page uses: a
// Workshop submission, a mission or the weapons of a balance change (#2002).
// A chunk of its own; the card loads it once it is on screen.
import { hasRole } from "@hype/auth/role-rank";
import { isLineId } from "@hype/contracts/balance/lists";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import type { WorkshopReviewDetail } from "@hype/contracts/workshop-reviews";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { MissionReviewActions } from "@/components/admin/mission-submissions/review-actions";
import { useSubmission } from "@/components/admin/mission-submissions/submission-queries";
import {
	waveText,
	waveTotals,
} from "@/components/admin/mission-submissions/submission-text";
import { WavePreview } from "@/components/admin/mission-submissions/wave-preview";
import { AttributeChanges } from "@/components/balance/attribute-changes-lazy";
import { WeaponStage } from "@/components/balance/weapon-tile";
import { Fold } from "@/components/core/fold";
import { versionText } from "@/components/mvm/mission-review-text";
import { ReviewChecks } from "@/components/mvm/review-checks";
import { MapPicture } from "@/components/servers/map-picture";
import { SIDE_TITLE } from "@/components/site/section-title";
import { SubmissionDesign } from "@/components/workshop/designer/submission-design";
import { TagList } from "@/components/workshop/shared";
import { StaffStepNote } from "@/components/workshop/staff-step-note";
import { SubmissionImages } from "@/components/workshop/submission-images";
import {
	SubmissionDescription,
	SubmissionLinks,
	SubmissionPicture,
	SubmissionVideo,
	SubmittedCard,
} from "@/components/workshop/submitted-parts";
import type { WorkshopDetail } from "@/components/workshop/types";
import { workshopDetailQuery } from "@/components/workshop/use-workshop-detail";
import { useMe } from "@/hooks/use-me";
import { countLabel } from "@/lib/format";
import { roleOf } from "@/lib/staff-role";

import { PreviewWaiting } from "./preview-waiting";
import { WORKSHOP_REVIEWS_KEY } from "./review-bits";

interface PreviewProps {
	review: WorkshopReviewDetail;
}

/** The Workshop entry as its own page reads it. */
function useEntry(id: string) {
	const me = useMe();
	return useQuery({
		...workshopDetailQuery<WorkshopDetail>({
			id,
			kind: "submission",
			path: `/api/workshop/submissions/${id}`,
			userId: me.data?.user.id ?? null,
		}),
		enabled: !me.isPending,
	});
}

/** Its page, for what is not part of the vote: comments, changes, history. */
function PageLink({ children, review }: PreviewProps & { children: string }) {
	return review.subjectHref ? (
		<Link
			className="w-fit rounded-md text-muted-foreground text-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			href={review.subjectHref as Route}
		>
			{children}
		</Link>
	) : null;
}

/** Its screenshots, words and video, in the order of its page. */
function EntryText({ detail }: { detail: WorkshopDetail }) {
	return (
		<>
			{detail.images.length > 0 ? (
				<SubmissionImages images={detail.images} />
			) : null}
			<Fold>
				<SubmissionDescription html={detail.submission.descriptionHtml} />
			</Fold>
			<SubmissionVideo source={detail.submission.source} />
		</>
	);
}

/** The card of an item made elsewhere, and the picture it was sent with. */
function EntryLook({ detail }: { detail: WorkshopDetail }) {
	const { design, submission } = detail;
	const { itemImage, thumbnail, type, weaponImage } = submission;
	const card = !design && (type === "Item" || type === "Weapon");
	const shown = thumbnail === itemImage || thumbnail === weaponImage;
	const picture = !design && (!card || (thumbnail !== "" && !shown));
	if (!(card || picture)) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-start gap-4">
			{card ? (
				<div className="w-full max-w-72">
					<SubmittedCard detail={detail} />
				</div>
			) : null}
			{picture ? (
				<div className="w-full max-w-64">
					<SubmissionPicture submission={submission} />
				</div>
			) : null}
		</div>
	);
}

function SubmissionPreview({ review }: PreviewProps) {
	const id = review.subjectId;
	const client = useQueryClient();
	const { data: me } = useMe();
	const entry = useEntry(id);
	if (!entry.data) {
		return <PreviewWaiting query={entry} />;
	}
	const { data: detail } = entry;
	const { submission } = detail;
	const { mapTypes, missionTypes, tags, type } = submission;
	const labels = [...new Set([...mapTypes, ...missionTypes, ...tags])];
	return (
		<>
			{detail.design ? (
				<SubmissionDesign
					detail={detail}
					onChanged={() =>
						client.invalidateQueries({
							queryKey: ["workshop", "submission", id],
						})
					}
				/>
			) : null}
			<EntryLook detail={detail} />
			<EntryText detail={detail} />
			{labels.length > 0 ? <TagList tags={labels} /> : null}
			<div className="max-w-72">
				<SubmissionLinks submission={submission} />
			</div>
			{type === "Item" ? (
				<StaffStepNote
					canMakeItem={hasRole(roleOf(me), "root")}
					itemType={submission.itemType}
					result={submission.result}
					submissionId={id}
				/>
			) : null}
			<PageLink review={review}>Workshop page and comments</PageLink>
		</>
	);
}

/** What the maker wrote about the mission; its waves stand without it. */
function MissionText({ id }: { id: string }) {
	const entry = useEntry(id);
	return entry.data ? <EntryText detail={entry.data} /> : null;
}

function MissionPreview({ review }: PreviewProps) {
	const id = review.subjectId;
	const client = useQueryClient();
	const query = useSubmission(id);
	if (!query.data) {
		return <PreviewWaiting query={query} />;
	}
	const { data: detail } = query;
	const { checks, map, needsRafmod, tier, waveList } = detail;
	const version = versionText(detail);
	return (
		<>
			<div className="grid gap-4 sm:grid-cols-[14rem_minmax(0,1fr)]">
				<MapPicture
					className="aspect-video w-full rounded-xl"
					height={252}
					map={map}
					width={448}
				/>
				<div className="grid content-start gap-1 text-sm">
					<p className="wrap-anywhere font-medium text-base">{map}</p>
					<p className="text-muted-foreground">
						{MISSION_TIER_LABELS[tier]}, {countLabel(waveList.length, "wave")}
						{needsRafmod ? ", needs Rafmod" : ""}
					</p>
					<p className="text-muted-foreground">
						{waveText(waveTotals(waveList))}
					</p>
					{version ? <p>{version}</p> : null}
				</div>
			</div>
			<WavePreview detail={detail} />
			<section className="space-y-2">
				<h2 className={SIDE_TITLE}>Checks</h2>
				{checks.length > 0 ? (
					<ReviewChecks checks={checks} />
				) : (
					<p className="text-muted-foreground text-sm">
						The checks found nothing wrong.
					</p>
				)}
			</section>
			<MissionText id={id} />
			{review.status === "open" && !review.mine ? (
				<div className="max-w-72">
					<MissionReviewActions
						onChanged={() =>
							client.invalidateQueries({ queryKey: WORKSHOP_REVIEWS_KEY })
						}
						submissionId={id}
						voteHere
					/>
				</div>
			) : (
				<PageLink review={review}>Mission page</PageLink>
			)}
		</>
	);
}

/** Each weapon it changes, with every old and new value. */
function BalancePreview({ review }: PreviewProps) {
	return (
		<>
			<Fold limit={640}>
				<ul className="grid gap-3">
					{review.edits.map(({ after, before, id, name }) => (
						<li
							className="flex min-w-0 items-start gap-3 rounded-xl bg-tint p-3"
							key={id}
						>
							{isLineId(id) ? null : (
								<WeaponStage
									className="size-20 shrink-0 rounded-lg p-1.5"
									id={id}
								/>
							)}
							<div className="min-w-0 flex-1 space-y-2">
								<p className="break-words font-medium">{name}</p>
								<AttributeChanges after={after} before={before} />
							</div>
						</li>
					))}
				</ul>
			</Fold>
			<PageLink review={review}>
				{review.kind === "suggestion" ? "Suggestion page" : "Weapon list"}
			</PageLink>
		</>
	);
}

function previewOf(review: WorkshopReviewDetail): ReactNode {
	if (review.kind === "submission") {
		return <SubmissionPreview review={review} />;
	}
	return review.kind === "mission" ? (
		<MissionPreview review={review} />
	) : (
		<BalancePreview review={review} />
	);
}

/** On the card's own fill, the fills of the page's parts take the next one. */
export function ReviewPreview({ review }: PreviewProps) {
	return (
		<div className="grid min-w-0 gap-5 [&_.bg-card]:bg-tint">
			{previewOf(review)}
		</div>
	);
}
