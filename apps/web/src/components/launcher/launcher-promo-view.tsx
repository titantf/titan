"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";

import { docsUrl } from "@/components/core/docs-link";
import type { LauncherRelease } from "@/lib/launcher/platforms";

import { LAUNCHER_COPY } from "./launcher-copy";
import {
	LauncherFiles,
	MainDownload,
	SYSTEM_NOTES,
	useLauncherBuild,
} from "./launcher-download";
import { LauncherStage } from "./launcher-stage";

/** The launcher's two help pages in apps/fumadocs. */
export const LAUNCHER_DOCS_PATH = "help/launcher";
export const LAUNCHER_RELEASES_PATH = "help/launcher-releases";

/** The banner's anchor on /downloads, for links from other pages. */
export const LAUNCHER_ANCHOR = "titan-launcher";

const QUIET_LINK =
	"rounded-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The button's two lines while the feed is read: their room, nothing to click. */
function ActionRoom() {
	return (
		<>
			<div className="h-12" />
			<p aria-hidden="true" className="invisible text-[13px]">
				{LAUNCHER_COPY.eyebrow}
			</p>
		</>
	);
}

/**
 * The Titan Launcher at the top of /downloads, the one place to get it: the
 * banner, then in the page's own quiet text what the system warns about, what
 * the launcher does and every file with its checksum, folded. Without a
 * release (the feed is still being read) it is the same picture and height
 * with no button.
 */
export function LauncherPromoView({
	className,
	release,
}: {
	className?: string;
	release: LauncherRelease | null;
}) {
	const picked = useLauncherBuild(release);
	const noted = picked?.os ?? "windows";
	return (
		<div
			className={cn("scroll-mt-6 space-y-4", className)}
			data-promo="launcher"
			id={LAUNCHER_ANCHOR}
		>
			<LauncherStage
				action={
					release ? (
						<MainDownload picked={picked} release={release} />
					) : (
						<ActionRoom />
					)
				}
				first
			/>
			<div
				className={cn(
					"space-y-2 text-muted-foreground text-sm",
					!release && "invisible"
				)}
			>
				<p className="max-w-prose empty:hidden">{SYSTEM_NOTES[noted]}</p>
				<details className="group">
					<summary
						className={cn(
							QUIET_LINK,
							"inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden"
						)}
					>
						{LAUNCHER_COPY.files}
						<ChevronDownIcon
							aria-hidden="true"
							className="size-4 transition-transform group-open:rotate-180"
						/>
					</summary>
					<div className="space-y-6 py-4">
						<LauncherFiles builds={release?.builds ?? []} noted={noted} />
						<p className="flex flex-wrap gap-x-6 gap-y-2">
							<a className={QUIET_LINK} href={docsUrl(LAUNCHER_DOCS_PATH)}>
								{LAUNCHER_COPY.docsLabel}
							</a>
							<a className={QUIET_LINK} href={docsUrl(LAUNCHER_RELEASES_PATH)}>
								{LAUNCHER_COPY.releasesLabel}
							</a>
						</p>
					</div>
				</details>
			</div>
		</div>
	);
}
