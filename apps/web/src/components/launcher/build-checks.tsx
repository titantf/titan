"use client";

import { cn } from "@hype/ui/lib/utils";

import { CopyButton } from "@/components/core/copy-button";
import type { LauncherBuild } from "@/lib/launcher/platforms";
import { buildLabel, shortSha256 } from "@/lib/launcher/platforms";

import { LAUNCHER_COPY } from "./launcher-copy";

/**
 * What a visitor checks before running a file: its SHA-256 (short on the
 * line, the full value in the title and the copy button) and, for Windows
 * and macOS, why the system warns before the first run. Under the main
 * button and under each file of "Other platforms".
 */
export function BuildChecks({
	build,
	className,
}: {
	build: LauncherBuild;
	className?: string;
}) {
	return (
		<div className={cn("flex flex-col gap-0.5 text-xs", className)}>
			<p className="flex items-center gap-0.5 whitespace-nowrap opacity-80">
				<span data-sha256={build.sha256} title={build.sha256}>
					{LAUNCHER_COPY.sha256} {shortSha256(build.sha256)}
				</span>
				<CopyButton
					className="text-current hover:bg-current/15 hover:text-current"
					label={`${LAUNCHER_COPY.copySha256} ${buildLabel(build)}`}
					size="icon-xs"
					value={build.sha256}
				/>
			</p>
			{build.os === "windows" ? (
				<p className="max-w-72 leading-snug opacity-80">
					{LAUNCHER_COPY.unsignedWindows}
				</p>
			) : null}
			{build.os === "darwin" ? (
				<p className="max-w-72 leading-snug opacity-80">
					{LAUNCHER_COPY.unnotarizedMac}
				</p>
			) : null}
		</div>
	);
}
