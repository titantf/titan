"use client";

// A reported gallery picture (#2062) on the report's page: the picture or
// video itself, who sent it in, where it is, and Remove. Removing has a route
// of its own, for pictures of the archive too; the gallery's rights apply.
import type { ReportedItem } from "@hype/contracts/admin-reports";
import { pictureOfReport } from "@hype/contracts/gallery-picture-report";
import { GALLERY_SUBMISSIONS_PATH } from "@hype/contracts/gallery-submissions";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageOffIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";

import {
	fail,
	NoActionNote,
	PlainText,
	SiteLink,
} from "@/components/admin/content/parts";
import { Fact } from "@/components/admin/kit/fact";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { ConfirmButton } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { REPORTS_KEY } from "./report-text";

type Picture = NonNullable<ReportedItem["picture"]>;

const FRAME = "max-h-[60vh] w-full rounded-xl bg-tint object-contain";

function View({ alt, picture }: { alt: string; picture: Picture }) {
	const [gone, setGone] = useState(false);
	const { height, url, video, width } = picture;
	if (gone) {
		return (
			<div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-tint text-muted-foreground text-sm">
				<ImageOffIcon aria-hidden className="size-6" />
				The {video ? "video" : "picture"} could not be loaded.
			</div>
		);
	}
	if (video) {
		return (
			// biome-ignore lint/a11y/useMediaCaption: a player's own clip; nobody writes captions for it
			<video
				aria-label={alt}
				className={FRAME}
				controls
				height={height}
				onError={() => setGone(true)}
				playsInline
				poster={url}
				preload="metadata"
				src={video}
				width={width}
			/>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: a stored WebP version from the media host; no next/image loader
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: a failed load, not an interaction
		<img
			alt={alt}
			className={FRAME}
			height={height}
			onError={() => setGone(true)}
			src={url}
			width={width}
		/>
	);
}

function RemoveButton({ id, noun }: { id: string; noun: string }) {
	const client = useQueryClient();
	const router = useRouter();
	const remove = useMutation({
		mutationFn: () => {
			const picture = pictureOfReport(id);
			if (!picture) {
				throw new Error(`Not a picture: ${id}`);
			}
			return api.post(
				`${GALLERY_SUBMISSIONS_PATH}/admin/pictures/${picture.set}/${picture.key}/take-down`
			);
		},
		onError: fail(`Could not remove the ${noun}.`),
		// Also after an error: someone else may have removed it meanwhile.
		onSettled: () => {
			client.invalidateQueries({ queryKey: REPORTS_KEY });
			router.refresh();
		},
		onSuccess: () => toast.success(`The ${noun} is removed.`),
	});
	return (
		<ConfirmButton
			busy={remove.isPending}
			confirmLabel="Remove"
			description={`Nobody sees the ${noun} on the site anymore. It is written to the staff log.`}
			destructive
			onConfirm={() => remove.mutate()}
			size="default"
			title={`Remove this ${noun}?`}
			variant="destructive"
		>
			<Trash2Icon data-icon="inline-start" />
			Remove {noun}
		</ConfirmButton>
	);
}

export function ReportedPicture({
	item,
	picture,
	sender,
}: {
	item: ReportedItem;
	picture: Picture;
	/** Who sent it in; null when nobody is on record. */
	sender: ReactNode;
}) {
	const noun = picture.video ? "video" : "picture";
	return (
		<>
			<View alt={item.text ?? `The reported ${noun}`} picture={picture} />
			{item.text === null ? null : <PlainText text={item.text} />}
			<dl className="grid gap-3 text-sm">
				{item.title ? <Fact label="Where">{item.title}</Fact> : null}
				<Fact label="Sent in by" long>
					{sender ?? "Nobody on record"}
				</Fact>
				<Fact label="Added">
					<StaffTime date={item.createdAt} />
				</Fact>
			</dl>
			{item.href ? <SiteLink href={item.href} /> : null}
			{item.state === "visible" ? (
				<div className="flex flex-wrap items-center gap-2">
					{item.can.remove ? (
						<RemoveButton id={item.id} noun={noun} />
					) : (
						<NoActionNote>
							Only staff who review the gallery can remove it.
						</NoActionNote>
					)}
				</div>
			) : null}
		</>
	);
}
