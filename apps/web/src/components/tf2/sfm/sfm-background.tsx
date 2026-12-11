"use client";

// Easy SFM's "Background" output: the frame on the stage becomes the
// player's page background behind every page of the site. This part writes
// it, says it is set, offers how dim it sits, and an undo.

import type { SfmStage } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { DimPicker } from "../backdrop/page-background-row";
import {
	clearPageBackground,
	pageBackgroundBlob,
	setPageBackground,
} from "../backdrop/page-background-store";

/** A wide screen's size: big enough for 1440p, small enough to keep. */
export const BACKGROUND_SIZE = { height: 1440, width: 2560 } as const;

/** A PNG still as WebP: a page background is a tenth of the size. */
async function asWebp(png: Blob): Promise<Blob> {
	try {
		const bitmap = await createImageBitmap(png);
		const canvas = document.createElement("canvas");
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
		bitmap.close();
		const webp = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, "image/webp", 0.86)
		);
		// A browser without a WebP writer hands back a PNG: keep the smaller.
		return webp && webp.size < png.size ? webp : png;
	} catch {
		return png;
	}
}

/**
 * Renders the frame on the stage and sets it as the page background.
 * Answers the picture it replaced, for an undo (null when there was none).
 */
export async function makeBackground(
	stage: SfmStage
): Promise<{ before: Blob | null }> {
	const before = await pageBackgroundBlob();
	const still = await stage.still(
		BACKGROUND_SIZE.width,
		BACKGROUND_SIZE.height
	);
	await setPageBackground(await asWebp(still));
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

	async function undo() {
		setBusy(true);
		try {
			await (before ? setPageBackground(before) : clearPageBackground());
			onUndone();
		} finally {
			setBusy(false);
		}
	}

	return (
		<div
			className="bg-muted/50 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl p-1.5 pl-3"
			role="status"
		>
			<span className="flex items-center gap-1.5 text-sm font-medium">
				<CheckIcon aria-hidden className="text-primary size-4" />
				Set behind every page
			</span>
			<div className="ml-auto flex items-center gap-1.5">
				<DimPicker disabled={busy} />
				<Button disabled={busy} onClick={undo} size="sm" variant="ghost">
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
			<span className="absolute top-3 left-3 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-white">
				Pages sit here
			</span>
		</div>
	);
}
