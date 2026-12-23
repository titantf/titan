import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { DownloadIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { LAUNCHER_COPY } from "@/components/launcher/launcher-copy";
import { LAUNCHER_ANCHOR } from "@/components/launcher/launcher-promo-view";
import {
	LauncherStage,
	STAGE_BUTTON,
} from "@/components/launcher/launcher-stage";

const DOWNLOADS_HREF = `/downloads#${LAUNCHER_ANCHOR}` as Route;

/**
 * Titan Launcher on the Play page: the launcher's banner, lower, with one
 * button to its place on /downloads, where the Windows and Mac builds and
 * their file checks are. It reads no release feed, so it never shows a
 * download button of its own that could lead nowhere. Inside Titan Launcher
 * itself (#944) the site shell carries `data-launcher`, and it stays hidden.
 */
export function LauncherBanner({ className }: { className?: string }) {
	return (
		<LauncherStage
			action={
				<Button
					className={STAGE_BUTTON}
					nativeButton={false}
					render={<Link href={DOWNLOADS_HREF} />}
				>
					<DownloadIcon data-icon="inline-start" />
					{LAUNCHER_COPY.button}
				</Button>
			}
			className={cn(
				"[--stage-height:21rem] group-data-launcher/shell:hidden",
				className
			)}
			data-promo="launcher-play"
		/>
	);
}
