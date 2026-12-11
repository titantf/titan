"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon, MonitorDownIcon, XIcon } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";

import { docsUrl } from "@/components/core/docs-link";
import { TitanMark } from "@/components/site/logo";
import type { LauncherRelease } from "@/lib/launcher/platforms";

import { BuildChecks } from "./build-checks";
import { LAUNCHER_COPY } from "./launcher-copy";
import {
	MainDownload,
	OtherPlatforms,
	useLauncherChoice,
} from "./launcher-download";
import type { LauncherShot } from "./launcher-shot";
import { LAUNCHER_SHOT } from "./launcher-shot";
import {
	LAUNCHER_STRIP_CLOSED,
	LAUNCHER_STRIP_COOKIE,
	LAUNCHER_STRIP_COOKIE_MAX_AGE,
} from "./launcher-strip";

export type LauncherPromoVariant = "banner" | "compact";

/** The help page that says what the launcher does. */
export const LAUNCHER_DOCS_PATH = "help/apps#titan-desktop";

/**
 * A version's section of the release notes page in the docs. The release step
 * writes that section in the release commit, so it exists before the feed
 * names the version: "0.1.0" is `#v0-1-0`.
 */
export function launcherNotesPath(version: string): string {
	return `help/launcher-releases#v${version.replaceAll(".", "-")}`;
}

/** The banner's anchor on /downloads, for links from other pages. */
export const LAUNCHER_ANCHOR = "titan-launcher";

/**
 * The promo wears the launcher's own hero: Titan blue with dark ink, in light
 * and dark mode alike. Chips and icon buttons inside take a see-through layer
 * of that ink (`--tint`), not the page's.
 */
const FILL =
	"bg-brand text-brand-foreground [--tint-strong:color-mix(in_oklab,var(--brand-foreground)_20%,transparent)] [--tint:color-mix(in_oklab,var(--brand-foreground)_11%,transparent)]";

/**
 * The row the main button and "Other platforms" share. From `sm` up it keeps
 * the height of its tallest state (the Windows button with its checks), so the
 * button appearing after hydration does not move the page. An empty main slot
 * takes no room in the row.
 */
const DOCK =
	"flex flex-col gap-x-8 gap-y-4 sm:flex-row sm:flex-wrap sm:items-start [&>[data-launcher-main=none]]:hidden";

/**
 * "Titan Desktop · v0.1.0 release notes", the small line above the title. The
 * version is the link to that version's release notes.
 */
function Eyebrow({ version }: { version: string }) {
	return (
		<p className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-bold tracking-[0.14em] uppercase">
			<MonitorDownIcon aria-hidden="true" className="size-3.5 shrink-0" />
			{LAUNCHER_COPY.eyebrow}
			<a
				className="font-medium tracking-normal normal-case underline underline-offset-2 opacity-80 hover:opacity-100"
				href={docsUrl(launcherNotesPath(version))}
			>
				v{version} {LAUNCHER_COPY.releaseNotes}
			</a>
		</p>
	);
}

function DocsLink() {
	return (
		<a
			className="font-medium underline underline-offset-2"
			href={docsUrl(LAUNCHER_DOCS_PATH)}
		>
			{LAUNCHER_COPY.docsLabel}
		</a>
	);
}

/** The app's window, leaning out of the banner's lower right corner. */
function Shot({ shot }: { shot: LauncherShot }) {
	return (
		<div aria-hidden="true" className="relative hidden min-h-72 lg:block">
			<div className="bg-brand-foreground absolute top-1 left-0 w-[118%] -rotate-2 overflow-hidden rounded-xl p-1.5 shadow-2xl">
				<Image
					alt={shot.alt}
					className="block h-auto w-full rounded-lg"
					height={shot.height}
					sizes="(min-width: 1024px) 620px, 0px"
					src={shot.src}
					width={shot.width}
				/>
			</div>
		</div>
	);
}

/** The banner at the top of /downloads. */
function Banner({
	className,
	release,
	shot,
}: {
	className?: string;
	release: LauncherRelease;
	shot: LauncherShot | null;
}) {
	const titleId = useId();
	const choice = useLauncherChoice(release);
	return (
		<section
			aria-labelledby={titleId}
			className={cn(
				"relative isolate scroll-mt-6 overflow-hidden rounded-3xl",
				FILL,
				className
			)}
			data-promo="launcher"
			data-variant="banner"
			id={LAUNCHER_ANCHOR}
		>
			<TitanMark
				className={cn(
					"pointer-events-none absolute -top-[14%] right-[4%] -z-10 h-[150%] rotate-[16deg] opacity-[0.13] max-sm:top-[-4%] max-sm:right-[-34%] max-sm:h-[70%] max-sm:opacity-[0.1]",
					// The picture carries the mark itself.
					shot && "lg:hidden"
				)}
			/>
			<div
				className={cn(
					"grid gap-x-10 gap-y-6 p-6 sm:p-8",
					shot && "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]"
				)}
			>
				<div className="min-w-0">
					<Eyebrow version={release.version} />
					<h2
						className="font-display mt-3 text-[34px] leading-[0.92] font-extrabold [overflow-wrap:anywhere] uppercase sm:text-[46px]"
						id={titleId}
					>
						{LAUNCHER_COPY.title}
					</h2>
					<p className="mt-3 max-w-[54ch] text-[15px] leading-snug">
						{LAUNCHER_COPY.body} <DocsLink />
					</p>
					<div className={cn(DOCK, "mt-6 sm:min-h-35")}>
						<MainDownload choice={choice} release={release} />
						<OtherPlatforms builds={choice.others} />
					</div>
				</div>
				{shot ? <Shot shot={shot} /> : null}
			</div>
		</section>
	);
}

/** The strip above the server list on /servers. It can be closed. */
function Strip({
	className,
	release,
}: {
	className?: string;
	release: LauncherRelease;
}) {
	const titleId = useId();
	const choice = useLauncherChoice(release);
	const [closed, setClosed] = useState(false);
	if (closed) {
		return null;
	}
	const close = () => {
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
		document.cookie = `${LAUNCHER_STRIP_COOKIE}=${LAUNCHER_STRIP_CLOSED}; path=/; max-age=${LAUNCHER_STRIP_COOKIE_MAX_AGE}; samesite=lax`;
		setClosed(true);
	};
	return (
		<section
			aria-labelledby={titleId}
			className={cn(
				"relative isolate overflow-hidden rounded-2xl p-4 pe-12",
				FILL,
				className
			)}
			data-promo="launcher"
			data-variant="compact"
		>
			<div className="flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-center">
				<div className="flex min-w-0 flex-1 items-center gap-3.5">
					<span className="bg-brand-foreground text-brand grid size-12 shrink-0 place-items-center rounded-xl">
						<TitanMark className="h-8" small />
					</span>
					<div className="min-w-0 space-y-1.5">
						<Eyebrow version={release.version} />
						<h2
							className="font-display text-xl leading-none font-extrabold [overflow-wrap:anywhere] uppercase"
							id={titleId}
						>
							{LAUNCHER_COPY.title}
						</h2>
						<p className="text-sm leading-snug">
							{LAUNCHER_COPY.compactBody} <DocsLink />
						</p>
					</div>
				</div>
				<MainDownload
					checks={false}
					choice={choice}
					className="shrink-0 sm:min-h-15 sm:items-end sm:text-end"
					compact
					release={release}
				/>
			</div>
			{/* Closed, the strip has one height before and after hydration. */}
			<details className="group mt-3">
				<summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium [&::-webkit-details-marker]:hidden">
					{LAUNCHER_COPY.checksSummary}
					<ChevronDownIcon
						aria-hidden="true"
						className="size-3.5 transition-transform group-open:rotate-180"
					/>
				</summary>
				<div className="mt-3 flex flex-col gap-x-10 gap-y-4 sm:flex-row sm:items-start">
					{choice.picked ? (
						<div className="flex flex-col items-start gap-2">
							<span className="text-[11px] font-bold tracking-[0.14em] uppercase opacity-80">
								{LAUNCHER_COPY.yourFile}
							</span>
							<BuildChecks build={choice.picked} />
						</div>
					) : null}
					<OtherPlatforms builds={choice.others} />
				</div>
			</details>
			<Button
				aria-label={LAUNCHER_COPY.close}
				className="absolute top-2 right-2 rounded-full text-current hover:bg-current/15 hover:text-current"
				onClick={close}
				size="icon-sm"
				type="button"
				variant="ghost"
			>
				<XIcon />
			</Button>
		</section>
	);
}

/**
 * The Titan Desktop promo: a banner at the top of /downloads, a compact
 * strip on /servers. Same build choice and links in both; the server
 * renders it only when the release feed is valid.
 */
export function LauncherPromoView({
	className,
	release,
	shot = LAUNCHER_SHOT,
	variant,
}: {
	className?: string;
	release: LauncherRelease;
	/** The picture of the app; the banner's mark stands in when there is none. */
	shot?: LauncherShot | null;
	variant: LauncherPromoVariant;
}) {
	return variant === "compact" ? (
		<Strip className={className} release={release} />
	) : (
		<Banner className={className} release={release} shot={shot} />
	);
}
