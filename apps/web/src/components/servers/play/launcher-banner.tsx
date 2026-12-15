import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { MonitorDownIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { LAUNCHER_COPY } from "@/components/launcher/launcher-copy";
import {
	LAUNCHER_ANCHOR,
	LAUNCHER_FILL,
} from "@/components/launcher/launcher-promo-view";
import { TitanMark } from "@/components/site/logo";

const DOWNLOADS_HREF = `/downloads#${LAUNCHER_ANCHOR}` as Route;

/**
 * Titan Desktop on the Play page: the launcher's blue band with one button to
 * its banner on /downloads, where the Windows and Mac builds and their file
 * checks are. It reads no release feed, so it never shows a download button
 * of its own that could lead nowhere.
 */
export function LauncherBanner({ className }: { className?: string }) {
	return (
		<section
			aria-labelledby="launcher-title"
			className={cn(
				"relative isolate overflow-hidden rounded-2xl",
				LAUNCHER_FILL,
				className
			)}
			data-promo="launcher-play"
		>
			<TitanMark className="pointer-events-none absolute -top-1/2 right-[3%] -z-10 h-[200%] rotate-[16deg] opacity-[0.13] max-sm:top-[-10%] max-sm:right-[-30%] max-sm:h-[90%]" />
			<div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:p-6">
				<div className="min-w-0">
					<p className="flex flex-wrap items-center gap-x-1.5 font-bold text-[11px] uppercase tracking-[0.14em]">
						<MonitorDownIcon aria-hidden="true" className="size-3.5 shrink-0" />
						{LAUNCHER_COPY.eyebrow}
						<span className="font-medium normal-case tracking-normal opacity-80">
							for Windows and Mac
						</span>
					</p>
					<h2
						className="mt-2 font-display font-extrabold text-[28px] uppercase leading-[0.95] sm:text-[32px]"
						id="launcher-title"
					>
						{LAUNCHER_COPY.title}
					</h2>
					<p className="mt-2 max-w-[62ch] text-sm leading-snug">
						{LAUNCHER_COPY.body}
					</p>
				</div>
				<Button
					className="h-11 shrink-0 self-start bg-brand-foreground px-5 text-[15px] text-brand hover:bg-brand-foreground/85 sm:self-center"
					nativeButton={false}
					render={<Link href={DOWNLOADS_HREF} />}
				>
					Get Titan Desktop
				</Button>
			</div>
		</section>
	);
}
