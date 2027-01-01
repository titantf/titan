"use client";

import { cn } from "@hype/ui/lib/utils";
import { SmileIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { emoteSrc } from "@/components/chat/emote-text";

/**
 * A reaction's picture: a user-provided emote (arbitrary hosts) that falls back to the smile
 * icon when it is missing or fails to load — also when it failed before
 * hydration, which fires no React onError.
 */
export function ReactionImage({
	name,
	src,
	className = "size-4",
}: {
	name: string;
	src: string | null | undefined;
	className?: string;
}) {
	const [failed, setFailed] = useState(false);
	// A listener rather than onError: also catches a load that failed before
	// hydration (complete with no pixels).
	const watch = useCallback((img: HTMLImageElement | null) => {
		if (!img) {
			return;
		}
		if (img.complete && img.naturalWidth === 0) {
			setFailed(true);
			return;
		}
		const fail = () => setFailed(true);
		img.addEventListener("error", fail, { once: true });
		return () => img.removeEventListener("error", fail);
	}, []);
	if (!src || failed) {
		return (
			<SmileIcon
				aria-label={`:${name}:`}
				className={className}
				data-emote-fallback=""
				role="img"
			/>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: user-provided emote URLs (arbitrary hosts)
		<img
			alt={`:${name}:`}
			className={cn(className, "object-contain")}
			height={16}
			ref={watch}
			src={emoteSrc(src)}
			width={16}
		/>
	);
}
