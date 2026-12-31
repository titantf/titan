"use client";

import { galleryPictureHref } from "@hype/contracts/gallery-submissions";
import type {
	GalleryAdminSubmission,
	GalleryBan,
} from "@hype/contracts/gallery-submissions-schemas";
import { UsersIcon } from "lucide-react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { SubmissionThumb } from "@/components/gallery/submit/submission-thumb";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { useSubmitBans, useTakeDown } from "./queries";
import { AllowButton } from "./sender";

/** Off the wall, or out of its map's gallery, after a yes. */
function TakeDownButton({ shot }: { shot: GalleryAdminSubmission }) {
	const takeDown = useTakeDown();
	const label =
		shot.place === "map" ? "Take out of the gallery" : "Take off the wall";
	return (
		<ConfirmButton
			busy={takeDown.isPending}
			confirmLabel={label}
			description={
				shot.place === "map"
					? "Nobody sees it on the map's page anymore. The player's list says it was taken down."
					: "Nobody sees it on the wall anymore, and it leaves the picture pack of Titan Desktop. The player's list says it was taken down."
			}
			destructive
			onConfirm={() => takeDown.mutate(shot.id)}
			title={`Take this ${shot.video ? "video" : "screenshot"} down?`}
			variant="secondary"
		>
			{label}
		</ConfirmButton>
	);
}

function DecidedRow({ shot }: { shot: GalleryAdminSubmission }) {
	return (
		<Panel className="flex flex-col gap-4 sm:flex-row">
			{/* A turned down file is deleted: no picture to show. */}
			{shot.status === "rejected" ? null : (
				<SubmissionThumb className="w-full sm:w-48" submission={shot} />
			)}
			<div className="grid min-w-0 flex-1 content-start gap-3 md:grid-cols-[minmax(0,1fr)_13rem]">
				<div className="min-w-0 space-y-2">
					<p className="break-words font-medium text-sm">
						{shot.caption ?? "No caption"}
					</p>
					{shot.rejectReason ? (
						<p className="break-words text-muted-foreground text-sm">
							{shot.rejectReason}
						</p>
					) : null}
					<p className="text-muted-foreground text-xs">
						From {shot.year}
						{shot.map ? ` on ${shot.map}` : null}
					</p>
					{shot.takenDown ? (
						<p className="text-muted-foreground text-sm">
							{shot.place === "map"
								? "Taken out of the map's gallery by staff"
								: "Taken off the wall by staff"}
						</p>
					) : null}
					{shot.galleryKey ? (
						<a
							className="inline-block rounded-md font-medium text-brand-text text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							href={galleryPictureHref(shot, shot.galleryKey)}
						>
							{shot.place === "map"
								? "View on the map's page"
								: "View on the wall"}
						</a>
					) : null}
				</div>
				<div className="space-y-2 text-sm">
					<Person
						avatar={shot.uploader.avatar}
						id={shot.uploader.id}
						name={shot.uploader.name}
						size="sm"
						steamId={shot.uploader.steamId}
					/>
					<div className="text-muted-foreground text-xs">
						{shot.decidedBy ? `Decided by ${shot.decidedBy.name}` : "Decided"}
						<StaffTime date={shot.decidedAt} />
					</div>
					{shot.galleryKey ? <TakeDownButton shot={shot} /> : null}
				</div>
			</div>
		</Panel>
	);
}

/** Accepted or rejected screenshots and videos, the latest first. */
export function DecidedList({
	shots,
}: {
	shots: readonly GalleryAdminSubmission[];
}) {
	return (
		<ul className="grid gap-3">
			{shots.map((shot) => (
				<li key={shot.id}>
					<DecidedRow shot={shot} />
				</li>
			))}
		</ul>
	);
}

function BannedRow({ ban }: { ban: GalleryBan }) {
	return (
		<Panel className="grid gap-3 md:grid-cols-[14rem_minmax(0,1fr)_auto] md:items-center">
			<Person
				avatar={ban.user.avatar}
				id={ban.user.id}
				name={ban.user.name}
				steamId={ban.user.steamId}
				sub={ban.user.steamId}
			/>
			<div className="min-w-0 text-sm">
				<p className="break-words">{ban.reason}</p>
				<div className="text-muted-foreground text-xs">
					{ban.by ? `By ${ban.by.name}` : null}
					<StaffTime date={ban.createdAt} />
				</div>
			</div>
			<AllowButton id={ban.user.id} name={ban.user.name} />
		</Panel>
	);
}

/** Players staff stopped from sending in screenshots. */
export function BannedPlayers() {
	const bans = useSubmitBans(true);
	return (
		<QueryState
			empty={
				<EmptyState
					hint="Players you ban from submitting are listed here. The rest of their account is not affected."
					icon={UsersIcon}
					title="Nobody is banned from submitting"
				/>
			}
			error={firstLoadError(bans)}
			isEmpty={!bans.data?.items.length}
			loading={bans.isPending}
			onRetry={bans.refetch}
			skeleton={<SkeletonList className="h-20" count={3} />}
		>
			<ul className="grid gap-3">
				{bans.data?.items.map((ban) => (
					<li key={ban.user.id}>
						<BannedRow ban={ban} />
					</li>
				))}
			</ul>
		</QueryState>
	);
}
