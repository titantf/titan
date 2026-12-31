"use client";

// Sending a mission in from /workshop/new (titantf/titan#1531). A mission is
// never uploaded: the player picks one they saved in the Mission Maker, and
// the form of the Mission Maker does the rest.
import { workshopMissionHref } from "@hype/contracts/mission-submissions";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
	type MissionSummary,
	missionErrorText,
	pageItems,
	useMyMissions,
} from "@/components/mvm/mission-account";
import { MissionSubmitForm } from "@/components/mvm/mission-submit-form";
import { countLabel } from "@/lib/format";

import { FormSection } from "./shared";

function MissionChoice({
	mission,
	onPick,
	picked,
}: {
	mission: MissionSummary;
	onPick: (slug: string) => void;
	picked: boolean;
}) {
	const { map, waves } = mission.payload;
	return (
		<li>
			<Button
				aria-pressed={picked}
				className="h-auto w-full flex-col items-start gap-0.5 py-2 text-left"
				onClick={() => onPick(mission.slug)}
				variant={picked ? "default" : "outline"}
			>
				<span className="w-full truncate">{mission.name}</span>
				<span className="w-full truncate text-xs opacity-80">
					{map}, {countLabel(waves, "wave")}
				</span>
			</Button>
		</li>
	);
}

function MyMissions({
	onPick,
	slug,
}: {
	onPick: (slug: string) => void;
	slug: string | null;
}) {
	const list = useMyMissions(true);
	if (list.isPending) {
		return (
			<div aria-busy="true" className="grid gap-2">
				<span className="sr-only">Loading your missions</span>
				<Skeleton className="h-13 rounded-lg" />
				<Skeleton className="h-13 rounded-lg" />
			</div>
		);
	}
	if (list.isLoadingError) {
		return (
			<div className="grid justify-items-start gap-2">
				<p className="text-destructive text-sm">
					{missionErrorText(list.error)}
				</p>
				<Button onClick={() => list.refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	}
	const missions = pageItems(list.data);
	if (missions.length === 0) {
		return (
			<p className="text-sm">
				You have no saved missions yet. Make one in the Mission Maker, save it
				to your account and come back.
			</p>
		);
	}
	return (
		<div className="grid gap-2">
			<ul className="-m-1 grid max-h-80 gap-2 overflow-y-auto p-1">
				{missions.map((mission) => (
					<MissionChoice
						key={mission.slug}
						mission={mission}
						onPick={onPick}
						picked={mission.slug === slug}
					/>
				))}
			</ul>
			{list.hasNextPage ? (
				<Button
					className="w-fit"
					disabled={list.isFetchingNextPage}
					onClick={() => list.fetchNextPage()}
					size="sm"
					variant="outline"
				>
					{list.isFetchingNextPage ? <Spinner /> : null}
					Load more
				</Button>
			) : null}
		</div>
	);
}

/** Steps 2 and 3 of a new submission of type Mission. */
export function MissionPicker() {
	const router = useRouter();
	const [slug, setSlug] = useState<string | null>(null);
	return (
		<>
			<FormSection
				description="Missions come from the Mission Maker. Pick one you saved."
				step={2}
				title="Your mission"
			>
				<MyMissions onPick={setSlug} slug={slug} />
				<Link
					className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
					href="/studio/missions"
				>
					Open the Mission Maker
				</Link>
			</FormSection>
			{slug ? (
				<FormSection
					description="Staff look at every mission before it goes on a server."
					step={3}
					title="Workshop details"
				>
					<MissionSubmitForm
						key={slug}
						onSent={(submission) => {
							router.push(workshopMissionHref(submission.id) as Route);
							router.refresh();
						}}
						slug={slug}
					/>
				</FormSection>
			) : null}
		</>
	);
}
