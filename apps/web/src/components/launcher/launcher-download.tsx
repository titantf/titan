"use client";

import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";

import { DownloadChip } from "@/components/core/download-chip";
import { DownloadStatus, fileClick } from "@/components/core/file-download";
import { formatBytes } from "@/lib/format";
import {
	buildLabel,
	LAUNCHER_OSES,
	type LauncherBuild,
	type LauncherOs,
	type LauncherRelease,
	OS_LABELS,
	otherBuilds,
	pickBuild,
	type Visitor,
} from "@/lib/launcher/platforms";

import { BuildChecks } from "./build-checks";
import { LAUNCHER_COPY } from "./launcher-copy";
import { STAGE_BUTTON } from "./launcher-stage";
import { useVisitor } from "./use-visitor";

/** The list of every file, where the button goes when no build fits. */
export const LAUNCHER_FILES_ID = "launcher-files";

/** TF2 is played on Windows, so its installer is offered until we know more. */
const UNKNOWN_VISITOR: Visitor = { arm: false, os: "windows" };

/** The build for the visitor's system; null when none runs there (a phone). */
export function useLauncherBuild(
	release: LauncherRelease | null
): LauncherBuild | null {
	const visitor = useVisitor() ?? UNKNOWN_VISITOR;
	return release ? pickBuild(release.builds, visitor) : null;
}

const withSize = (text: string, size: number | null) =>
	size ? `${text} · ${formatBytes(size)}` : text;

/** The systems a release has files for, in the list's order. */
const systemsOf = (builds: readonly LauncherBuild[]): LauncherOs[] =>
	LAUNCHER_OSES.filter((os) => builds.some((build) => build.os === os));

/** Opens the folded list before the browser goes to it. */
function openFiles() {
	document
		.getElementById(LAUNCHER_FILES_ID)
		?.closest("details")
		?.setAttribute("open", "");
}

/**
 * The one Download button with what it gets under it: the file for the
 * visitor's system, or the list of every file on a phone and any other system
 * without a build. Both are two lines, so the change after hydration moves
 * nothing.
 */
export function MainDownload({
	picked,
	release,
}: {
	picked: LauncherBuild | null;
	release: LauncherRelease;
}) {
	const href = picked?.url ?? `#${LAUNCHER_FILES_ID}`;
	return (
		<>
			<Button
				className={STAGE_BUTTON}
				data-launcher-main={picked ? "file" : "list"}
				nativeButton={false}
				onClick={picked ? fileClick({ href }) : openFiles}
				render={<a href={href} />}
			>
				<DownloadIcon data-icon="inline-start" />
				{LAUNCHER_COPY.button}
			</Button>
			<p className="text-[13px] opacity-80">
				{picked
					? withSize(
							`${buildLabel(picked)} · v${picked.version ?? release.version}`,
							picked.size
						)
					: `${systemsOf(release.builds)
							.map((os) => OS_LABELS[os])
							.join(", ")} · v${release.version}`}
			</p>
			{picked ? (
				<DownloadStatus
					className="text-current opacity-80"
					file={{ href: picked.url }}
				/>
			) : null}
		</>
	);
}

/** What a system says before the first run, for the ones that warn. */
export const SYSTEM_NOTES: Partial<Record<LauncherOs, string>> = {
	darwin: LAUNCHER_COPY.unnotarizedMac,
	windows: LAUNCHER_COPY.unsignedWindows,
};

/** Every file by system: a chip with its size, and its SHA-256 to copy. */
export function LauncherFiles({
	builds,
	noted,
}: {
	builds: readonly LauncherBuild[];
	/** The system whose note already stands above the list. */
	noted?: LauncherOs;
}) {
	const sorted = otherBuilds(builds, null);
	return (
		<div className="grid gap-6 md:grid-cols-2" id={LAUNCHER_FILES_ID}>
			{systemsOf(sorted).map((os) => (
				<section className="space-y-3" key={os}>
					<h3 className="font-semibold text-foreground text-sm">
						{OS_LABELS[os]}
					</h3>
					{os === noted ? null : (
						<p className="max-w-prose empty:hidden">{SYSTEM_NOTES[os]}</p>
					)}
					<ul className="flex flex-wrap items-start gap-x-6 gap-y-4 text-foreground">
						{sorted
							.filter((build) => build.os === os)
							.map((build) => (
								<li className="flex flex-col items-start gap-1" key={build.url}>
									<DownloadChip
										href={build.url}
										newTab={false}
										onClick={fileClick({ href: build.url })}
									>
										{withSize(
											build.version
												? `${buildLabel(build)} · v${build.version}`
												: buildLabel(build),
											build.size
										)}
									</DownloadChip>
									<DownloadStatus
										className="max-w-60"
										file={{ href: build.url }}
									/>
									<BuildChecks build={build} />
								</li>
							))}
					</ul>
				</section>
			))}
		</div>
	);
}
