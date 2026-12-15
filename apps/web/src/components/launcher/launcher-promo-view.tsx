"use client";

import { cn } from "@hype/ui/lib/utils";
import { MonitorDownIcon } from "lucide-react";
import Image from "next/image";
import { useId } from "react";

import { docsUrl } from "@/components/core/docs-link";
import { TitanMark } from "@/components/site/logo";
import type { LauncherRelease } from "@/lib/launcher/platforms";

import { LAUNCHER_COPY } from "./launcher-copy";
import {
	MainDownload,
	OtherPlatforms,
	useLauncherChoice,
} from "./launcher-download";
import { LAUNCHER_SHOT, type LauncherShot } from "./launcher-shot";

/**
 * The help page that says what the launcher does: the "Titan content"
 * section of help/downloads in apps/fumadocs.
 */
export const LAUNCHER_DOCS_PATH = "help/downloads#titan-content";

/** The banner's anchor on /downloads, for links from other pages. */
export const LAUNCHER_ANCHOR = "titan-launcher";

/**
 * The promo wears the launcher's own hero: Titan blue with dark ink, in light
 * and dark mode alike. Chips and icon buttons inside take a see-through layer
 * of that ink (`--tint`), not the page's.
 */
export const LAUNCHER_FILL =
	"bg-brand text-brand-foreground [--tint-strong:color-mix(in_oklab,var(--brand-foreground)_20%,transparent)] [--tint:color-mix(in_oklab,var(--brand-foreground)_11%,transparent)]";

/**
 * The row the main button and "Other platforms" share. From `sm` up it keeps
 * the height of its tallest state (the Windows button with its checks), so the
 * button appearing after hydration does not move the page. An empty main slot
 * takes no room in the row.
 */
const DOCK =
	"flex flex-col gap-x-8 gap-y-4 sm:flex-row sm:flex-wrap sm:items-start [&>[data-launcher-main=none]]:hidden";

/** "Titan Desktop · v0.1.1", the small line above the title. */
function Eyebrow({ version }: { version: string }) {
	return (
		<p className="flex flex-wrap items-center gap-x-1.5 font-bold text-[11px] uppercase tracking-[0.14em]">
			<MonitorDownIcon aria-hidden="true" className="size-3.5 shrink-0" />
			{LAUNCHER_COPY.eyebrow}
			<span className="font-medium normal-case tabular-nums tracking-normal opacity-80">
				v{version}
			</span>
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
			<div className="absolute top-1 left-0 w-[118%] -rotate-2 overflow-hidden rounded-xl bg-brand-foreground p-1.5 shadow-2xl">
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

/**
 * The Titan Desktop banner at the top of /downloads, the one place to get the
 * launcher. The server renders it only when the release feed is valid.
 */
export function LauncherPromoView({
	className,
	release,
	shot = LAUNCHER_SHOT,
}: {
	className?: string;
	release: LauncherRelease;
	/** The picture of the app; the banner's mark stands in when there is none. */
	shot?: LauncherShot | null;
}) {
	const titleId = useId();
	const choice = useLauncherChoice(release);
	return (
		<section
			aria-labelledby={titleId}
			className={cn(
				"relative isolate scroll-mt-6 overflow-hidden rounded-3xl",
				LAUNCHER_FILL,
				className
			)}
			data-promo="launcher"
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
						className="mt-3 font-display font-extrabold text-[34px] uppercase leading-[0.92] [overflow-wrap:anywhere] sm:text-[46px]"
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
