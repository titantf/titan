// App updates as the UI sees them. The Rust side checks and downloads in
// the background (src-tauri/src/updater.rs); the UI only shows where it is
// and offers "Restart to update" once a download is ready.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { formatBytes } from "./format";
import { keys } from "./keys";
import { useEvent } from "./queries";
import { call } from "./tauri";
import type { AppInfo, UpdateStatus } from "./types";

/** The updater status, kept current by `updater://status` events. */
export function useUpdateStatus() {
	const client = useQueryClient();
	const onStatus = useCallback(
		(status: UpdateStatus) => client.setQueryData(keys.update, status),
		[client]
	);
	useEvent("updater://status", onStatus);
	return useQuery({
		queryFn: () => call("update_status"),
		queryKey: keys.update,
		staleTime: Number.POSITIVE_INFINITY,
	});
}

/** Whole percent of a download, or null while the size is unknown. */
export function downloadPercent(downloaded: number, total: number | null) {
	if (!total || total <= 0) {
		return null;
	}
	return Math.min(100, Math.floor((downloaded / total) * 100));
}

/** The Settings line under "Updates". */
export function updateDescription(
	status: UpdateStatus | undefined,
	info: AppInfo | undefined
): string {
	const version = `Version ${status?.currentVersion ?? info?.version ?? "…"}`;
	if (!status) {
		return `${version} · ${info?.platform ?? ""} ${info?.arch ?? ""}`.trim();
	}
	if (!status.configured) {
		return "Updates are not configured for this build";
	}
	switch (status.phase) {
		case "checking":
			return `${version} · Checking for updates…`;
		case "upToDate":
			return `${version} · You're on the latest version`;
		case "downloading": {
			const percent = downloadPercent(status.downloaded, status.total);
			const done =
				percent === null ? formatBytes(status.downloaded) : `${percent}%`;
			return `Downloading version ${status.version} in the background · ${done}`;
		}
		case "ready":
			return `Version ${status.version} is downloaded. Restart to finish updating.`;
		case "error":
			return `${version} · Couldn't check for updates: ${status.message}`;
		default:
			return `${version} · Updates download in the background`;
	}
}
