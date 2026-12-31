"use client";

// Photos stored as a post's attachments, above its text, in the same card
// stack as the pictures in its body (photo-stack/). Nothing when it has none.
import { useMemo } from "react";

import { uploadSrc } from "@/lib/art-src";

import { useLeadPost } from "./lead-post";
import { storedPicture } from "./news/news-logic";
import { PhotoStack } from "./photo-stack/photo-stack";
import { PostBody } from "./photo-stack/post-body";
import type { StackPhoto } from "./photo-stack/stack-geometry";
import type { PostAttachment } from "./post-attachment";
import type { FeedPost } from "./types";

/** The photos the site may draw: its own stored pictures only. */
export function drawablePhotos(
	attachments: PostAttachment[] | undefined
): StackPhoto[] {
	return (attachments ?? []).flatMap((a) => {
		const url = storedPicture(a.url);
		if (!url) {
			return [];
		}
		return [
			{
				alt: a.alt?.trim() ?? "",
				color: a.color,
				height: a.height,
				id: a.id,
				thumb: storedPicture(a.thumbUrl) ?? uploadSrc(url) ?? url,
				url,
				width: a.width,
			},
		];
	});
}

export function PostPhotos({
	attachments,
	className,
	eager,
}: {
	attachments: PostAttachment[] | undefined;
	className?: string;
	/** Load the first photo at once, for a post that is on screen first. */
	eager?: boolean;
}) {
	const photos = useMemo(() => drawablePhotos(attachments), [attachments]);
	return photos.length > 0 ? (
		<PhotoStack className={className} eager={eager} photos={photos} />
	) : null;
}

/** A feed post's photos (when it shows them) and text, in the feed's type. */
export function FeedPostBody({
	photos,
	post,
}: {
	photos: boolean;
	post: FeedPost;
}) {
	const lead = useLeadPost() === "first";
	return (
		<>
			{photos ? (
				<PostPhotos
					attachments={post.attachments}
					className="mt-1.5 mb-1"
					eager={lead}
				/>
			) : null}
			{post.html ? (
				<PostBody
					className="mt-0.5"
					eager={lead}
					html={post.html}
					textClassName="text-[15px]"
				/>
			) : null}
		</>
	);
}
