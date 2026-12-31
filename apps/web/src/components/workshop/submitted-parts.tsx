"use client";

// What was sent in, piece by piece: its text, its video, its picture, its item
// card and its files. The Workshop page and the staff vote (#2002) show the
// same ones.
import { itemTypeName } from "@hype/contracts/item-type-names";
import { linkTargetProps } from "@hype/contracts/own-site";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { DownloadIcon, ExternalLinkIcon } from "lucide-react";
import dynamic from "next/dynamic";

import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { Prose } from "@/components/site/prose";
import { SIDE_TITLE } from "@/components/site/section-title";
import { linkKind } from "@/lib/file-progress";
import { youtubeIdOfLink } from "@/lib/video-embeds";

import { DefaultThumbnail } from "./default-thumbnail";
import { SubmittedItemCard } from "./item-preview";
import { TagList } from "./shared";
import type { WorkshopDetail, WorkshopSubmission } from "./types";

/* The YouTube video a submission credits as its source (#468). */
const SourceVideo = dynamic(() =>
	import("./studio/source-video").then((m) => m.SourceVideo)
);

export function SubmissionDescription({ html }: { html: string }) {
	return (
		<section className="space-y-2">
			<h2 className={SIDE_TITLE}>Description</h2>
			{html ? (
				<Prose html={html} />
			) : (
				<p className="text-muted-foreground text-sm">
					The author has not written a description.
				</p>
			)}
		</section>
	);
}

/** The video its source link goes to, if it is one. */
export function SubmissionVideo({ source }: { source: string }) {
	return youtubeIdOfLink(source) ? (
		<section className="max-w-xl space-y-2">
			<h2 className={SIDE_TITLE}>Video</h2>
			<SourceVideo link={source} />
		</section>
	) : null;
}

/** Its picture, or one made from its title. */
export function SubmissionPicture({
	submission: { thumbnail, title, type },
}: {
	submission: Pick<WorkshopSubmission, "thumbnail" | "title" | "type">;
}) {
	return thumbnail ? (
		// biome-ignore lint/performance/noImgElement: arbitrary user-provided image hosts
		<img
			alt=""
			className="aspect-square w-full rounded-2xl bg-card object-cover"
			height={280}
			src={thumbnail}
			width={280}
		/>
	) : (
		<div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-card">
			<DefaultThumbnail label={type} title={title} />
		</div>
	);
}

const STAT_COLOR = /color:\s*(\w+)/iu;

function statClass(type: string): string {
	const color = STAT_COLOR.exec(type)?.[1]?.toLowerCase();
	if (color === "red") {
		return "text-destructive";
	}
	if (color === "blue") {
		return "text-sky-700 dark:text-sky-500";
	}
	return "text-foreground";
}

/**
 * The item or weapon in its preview card; of a map, its types. A designed item
 * (tag, dye, chat line, sound) has ./designer/submission-design instead, and a
 * mission ./mission-detail.
 */
export function SubmittedCard({ detail }: { detail: WorkshopDetail }) {
	const s = detail.submission;
	if (detail.design || detail.mission) {
		return null;
	}
	if (s.type === "Item") {
		return (
			<SubmittedItemCard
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
				<SubmittedItemCard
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
	return <TagList tags={[...s.mapTypes, ...s.missionTypes]} />;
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

/** Its file, and where it comes from. */
export function SubmissionLinks({
	submission: { file, source },
}: {
	submission: Pick<WorkshopSubmission, "file" | "source">;
}) {
	return file || source ? (
		<div className="grid gap-2">
			{file ? <FileButton href={file} /> : null}
			{source ? (
				<a
					className={cn(buttonVariants({ variant: "outline" }))}
					href={source}
					rel="nofollow noopener noreferrer"
					target="_blank"
				>
					<ExternalLinkIcon />
					Original source
				</a>
			) : null}
		</div>
	) : null;
}
