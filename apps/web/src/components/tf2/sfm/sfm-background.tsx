"use client";

// Easy SFM's "Background" output: the frame on the stage becomes the
// player's page background behind every page of the site. This part writes
// it, says it is set, offers how dim it sits, and an undo.

import { PAGE_BACKGROUND_LIMITS } from "@hype/contracts/page-background";
import type { SfmStage } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { useMe } from "@/hooks/use-me";
import { errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { DimPicker } from "../backdrop/page-background-row";
import {
	clearPageBackground,
	pageBackgroundBlob,
	setPageBackground,
	usePageBackground,
} from "../backdrop/page-background-store";

/** A wide screen's size: big enough for 1440p, small enough to keep. */
export const BACKGROUND_SIZE = { height: 1440, width: 2560 } as const;

/**
 * How a still is packed, best first; a later one only when the picture is
 * over what an account keeps. JPEG is for a browser without a WebP writer.
 */
const PACKINGS = [
	["image/webp", 0.86],
	["image/webp", 0.7],
	["image/jpeg", 0.86],
	["image/jpeg", 0.7],
] as const;

/** A PNG still packed small: a page background is a tenth of the size. */
async function asSmall(png: Blob): Promise<Blob> {
	try {
		const bitmap = await createImageBitmap(png);
		const canvas = document.createElement("canvas");
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
		bitmap.close();
		let smallest = png;
		for (const [type, quality] of PACKINGS) {
			// biome-ignore lint/performance/noAwaitInLoops: the next one is only needed when this one is too large.
			const packed = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, type, quality)
			);
			if (packed && packed.size < smallest.size) {
				smallest = packed;
			}
			if (smallest.size <= PAGE_BACKGROUND_LIMITS.uploadBytes) {
				break;
			}
		}
		return smallest;
	} catch {
		return png;
	}
}

/**
 * Renders the frame on the stage and sets it as the page background, on the
 * account of `userId` too (null while signed out).
 * Answers the picture it replaced, for an undo (null when there was none).
 */
export async function makeBackground(
	stage: SfmStage,
	userId: string | null
): Promise<{ before: Blob | null }> {
	const before = await pageBackgroundBlob(userId);
	const still = await stage.still(
		BACKGROUND_SIZE.width,
		BACKGROUND_SIZE.height
	);
	await setPageBackground(await asSmall(still), userId);
	return { before };
}

/** Under the Render button once a background is set. */
export function SfmBackgroundSet({
	before,
	onUndone,
}: {
	/** The picture it replaced; null when the site's own was showing. */
	before: Blob | null;
	onUndone: () => void;
}) {
	const [busy, setBusy] = useState(false);
	const { account, sending } = usePageBackground();
	const { data: me } = useMe();
	const userId = me?.user.id ?? null;
	const onlyHere = userId !== null && !sending && account !== userId;

	async function undo() {
		setBusy(true);
		try {
			await (before
				? setPageBackground(before, userId)
				: clearPageBackground(userId));
			onUndone();
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setBusy(false);
		}
	}

	return (
		<div
			className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 p-1.5 pl-3"
			role="status"
		>
			<span className="flex items-center gap-1.5 font-medium text-sm">
				<CheckIcon aria-hidden className="size-4 text-primary" />
				{onlyHere
					? "Set on this device, not saved to your account"
					: "Set behind every page"}
			</span>
			<div className="ml-auto flex items-center gap-1.5">
				<DimPicker disabled={busy} />
				<Button busy={busy} onClick={undo} size="sm" variant="ghost">
					<Undo2Icon aria-hidden />
					Undo
				</Button>
			</div>
		</div>
	);
}

/**
 * Over the stage while "Background" is picked: where the page's own column
 * will sit over the picture, so the merc can be put beside it.
 */
export function SfmColumnGuide() {
	return (
		<div
			aria-hidden
			className="pointer-events-none absolute inset-y-0 left-1/2 w-[60%] -translate-x-1/2 bg-black/35"
		>
			<span className="absolute top-3 left-3 rounded-md bg-black/60 px-2 py-1 font-medium text-white text-xs">
				Pages sit here
			</span>
		</div>
	);
}
