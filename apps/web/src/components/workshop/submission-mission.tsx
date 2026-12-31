"use client";

// Missions in the submission form (titantf/titan#1531): a new one is picked
// from the Mission Maker, and an edit leaves the mission itself alone.
import { missionMakerHref } from "@hype/contracts/mission-submissions";
import { buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import { FormSection } from "./shared";
import { Choice, Field, type SectionProps } from "./submission-fields";
import { WORKSHOP_TYPES, type WorkshopType } from "./types";

/* Reads mission files, so only who picks "Mission" loads it. */
export const MissionPicker = dynamic(
	() => import("./mission-picker").then((m) => m.MissionPicker),
	{ loading: () => <Skeleton className="mt-6 h-48 w-full" />, ssr: false }
);

/** A mission stays one on an edit; a designed item stays an item. */
export function TypeField({
	form,
	set,
	edited,
	designed,
}: SectionProps & { designed: boolean; edited: boolean }) {
	const isMission = form.type === "Mission";
	return (
		<Field htmlFor="ws-type" label="Submission type">
			<Choice
				disabled={designed || (edited && isMission)}
				id="ws-type"
				onChange={(v) => set("type", v as WorkshopType)}
				// Nothing else turns into a mission: those come from the Mission Maker.
				options={
					edited && !isMission
						? WORKSHOP_TYPES.filter((type) => type !== "Mission")
						: WORKSHOP_TYPES
				}
				value={form.type}
			/>
		</Field>
	);
}

/** On an edit of one staff accepted: what this form no longer changes. */
export function AcceptedNote() {
	return (
		<FormSection step={4} title="Accepted">
			<p className="text-sm">
				Staff accepted this one, so what they voted on stays as it is. You can
				still change its title, thumbnail, description, tags and screenshots.
			</p>
		</FormSection>
	);
}

/** On an edit: says what this form does not change, and where to do that. */
export function MissionNote({ slug }: { slug: string | null }) {
	return (
		<FormSection step={4} title="The mission">
			{slug ? (
				<>
					<p className="text-sm">
						This form changes the Workshop page only. To change the mission
						itself, edit it in the Mission Maker and send in a new version.
					</p>
					<Link
						className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
						href={missionMakerHref(slug) as Route}
					>
						Open in the Mission Maker
					</Link>
				</>
			) : (
				<p className="text-sm">
					This form changes the Workshop page only. The mission's files stay as
					they are.
				</p>
			)}
		</FormSection>
	);
}
