"use client";

// Step 4: titan.tf's server builds the HUD from the layout and your fonts
// and the browser saves the zip. Fonts the layout uses but this browser no
// longer has are named first, since the build needs their files.

import { ApiError } from "@hype/contracts/http-client";
import type { HudLayout } from "@hype/tf-hud";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { DownloadIcon } from "lucide-react";

import { compileLayout, saveFile } from "@/lib/tf2/hud/api";
import { fontName } from "@/lib/tf2/hud/look";

import { SfmStep } from "../sfm/sfm-step";
import { stepNumber } from "./steps";
import type { FontFiles } from "./use-font-files";

const SECOND_MS = 1000;

/** What the page says when the server would not build the HUD. */
export function compileError(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "The HUD could not be built. Check your connection and try again.";
	}
	if (error.status === 429) {
		const wait = Math.ceil((error.retryAfterMs ?? 60 * SECOND_MS) / SECOND_MS);
		return `That is a lot of builds in a row. Try again in ${wait} s.`;
	}
	return error.message;
}

export function DownloadStep({
	fonts,
	layout,
}: {
	fonts: FontFiles;
	layout: HudLayout;
}) {
	const missing = fonts.missing(layout);
	const build = useMutation({
		mutationFn: () => compileLayout(layout, fonts.uploads(layout)),
		onSuccess: (zip) => saveFile(zip.blob, zip.name),
	});
	return (
		<SfmStep n={stepNumber("Download")} title="Download">
			{missing.length > 0 ? (
				<p className="text-destructive text-sm" role="alert">
					Upload {missing.map(fontName).join(", ")} again under Look, or remove{" "}
					{missing.length === 1 ? "it" : "them"}, to build this HUD.
				</p>
			) : null}
			<Button
				className="w-full"
				disabled={missing.length > 0 || build.isPending}
				onClick={() => build.mutate()}
				size="lg"
			>
				<DownloadIcon />
				{build.isPending ? "Building your HUD" : `Download ${layout.name}`}
			</Button>
			{build.isError ? (
				<p className="text-destructive text-sm" role="alert">
					{compileError(build.error)}
				</p>
			) : null}
			{build.isSuccess ? (
				<p className="text-sm" role="status">
					Saved {build.data.name}. Unzip it into tf/custom and restart TF2.
				</p>
			) : (
				<p className="text-muted-foreground text-sm">
					Unzip the download into tf/custom and restart TF2.
				</p>
			)}
		</SfmStep>
	);
}
