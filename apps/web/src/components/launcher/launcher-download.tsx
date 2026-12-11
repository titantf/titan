"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { DownloadIcon } from "lucide-react";
import { useId } from "react";

import { DownloadChip } from "@/components/core/download-chip";
import { formatBytes } from "@/lib/format";
import type {
	LauncherBuild,
	LauncherRelease,
	Visitor,
} from "@/lib/launcher/platforms";
import { buildLabel, otherBuilds, pickBuild } from "@/lib/launcher/platforms";

import { BuildChecks } from "./build-checks";
import { LAUNCHER_COPY } from "./launcher-copy";
import { useVisitor } from "./use-visitor";

export interface LauncherChoice {
	/** Every build but the main one (all of them before the visitor is known). */
	others: LauncherBuild[];
	/** The build for the visitor's system, if there is one. */
	picked: LauncherBuild | null;
	/** Null until the browser has said which system it runs on. */
	visitor: Visitor | null;
}

/** The visitor's build and the rest, for one release. */
export function useLauncherChoice(release: LauncherRelease): LauncherChoice {
	const visitor = useVisitor();
	const picked = visitor ? pickBuild(release.builds, visitor) : null;
	return { others: otherBuilds(release.builds, picked), picked, visitor };
}

const withSize = (text: string, size: number | null) =>
	size ? `${text} · ${formatBytes(size)}` : text;

/**
 * The main button with its build, version, size and checks. Empty when there
 * is no build for the visitor's system (macOS, phones, ARM Linux) and before
 * hydration: then only "Other platforms" shows. The promo keeps the height
 * of the row this sits in (launcher-promo-view.tsx), so the button appearing
 * does not move the page; an empty slot takes no room.
 */
export function MainDownload({
	checks = true,
	choice,
	className,
	compact = false,
	release,
}: {
	/** False when the promo shows the build's checks elsewhere (the strip). */
	checks?: boolean;
	choice: LauncherChoice;
	className?: string;
	compact?: boolean;
	release: LauncherRelease;
}) {
	const { picked } = choice;
	return (
		<div
			className={cn(
				"flex flex-col items-start gap-1.5",
				!picked && "max-sm:hidden",
				className
			)}
			data-launcher-main={picked ? "button" : "none"}
		>
			{picked ? (
				<>
					<Button
						className={cn(
							"bg-brand-foreground text-brand hover:bg-brand-foreground/85",
							compact ? "h-9 px-3.5" : "h-11 px-5 text-[15px]"
						)}
						nativeButton={false}
						render={<a href={picked.url} />}
					>
						<DownloadIcon data-icon="inline-start" />
						{LAUNCHER_COPY.button}
					</Button>
					<p className="text-xs opacity-80">
						{withSize(
							`${buildLabel(picked)} · v${release.version}`,
							picked.size
						)}
					</p>
					{checks ? <BuildChecks build={picked} /> : null}
				</>
			) : null}
		</div>
	);
}

/** "Other platforms": a chip per remaining build, with its size and checks. */
export function OtherPlatforms({
	builds,
	className,
}: {
	builds: readonly LauncherBuild[];
	className?: string;
}) {
	const labelId = useId();
	if (builds.length === 0) {
		return null;
	}
	return (
		<div className={cn("flex flex-col items-start gap-2", className)}>
			<span
				className="text-[11px] font-bold tracking-[0.14em] uppercase opacity-80"
				id={labelId}
			>
				{LAUNCHER_COPY.others}
			</span>
			<ul
				aria-labelledby={labelId}
				className="flex flex-wrap items-start gap-x-5 gap-y-3"
			>
				{builds.map((build) => (
					<li
						className="flex flex-col items-start gap-1 [&>a]:whitespace-nowrap"
						key={build.url}
					>
						<DownloadChip href={build.url} newTab={false}>
							{withSize(buildLabel(build), build.size)}
						</DownloadChip>
						<BuildChecks build={build} />
					</li>
				))}
			</ul>
		</div>
	);
}
