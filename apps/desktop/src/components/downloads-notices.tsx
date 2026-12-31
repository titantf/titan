// What stops the Downloads page from getting packs: a list that didn't load, or
// no TF2 folder.
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { CloudOffIcon, FolderIcon, RefreshCwIcon } from "lucide-react";

import { type Retryable, useConnection, useRetry } from "../lib/connection";
import { useTf2Folder } from "../lib/use-tf2-folder";
import { DlButton } from "./download-item";

export function Notices({
	offlineReason,
	query,
	tf2Found,
}: {
	offlineReason: string | null | undefined;
	query: Retryable;
	tf2Found: boolean;
}) {
	const { busy, retry } = useRetry(query);
	const folder = useTf2Folder();
	// Offline, the banner above the page says it and has the Retry.
	const online = useConnection().state === "online";
	return (
		<>
			{offlineReason && online ? (
				<Alert className="mb-6.5 rounded-2xl border-0 bg-card p-4" role="alert">
					<CloudOffIcon />
					<AlertTitle>The pack list didn't load</AlertTitle>
					<AlertDescription>
						<p>{offlineReason} What you already downloaded still works.</p>
						<DlButton
							disabled={busy}
							icon={<RefreshCwIcon />}
							label="Retry"
							onClick={retry}
						/>
					</AlertDescription>
				</Alert>
			) : null}
			{tf2Found ? null : (
				<Alert
					className="mb-6.5 rounded-2xl border-0 bg-card p-4"
					role="alert"
					variant="destructive"
				>
					<AlertTitle>TF2 not found</AlertTitle>
					<AlertDescription>
						<p>Choose your Team Fortress 2 folder to install content.</p>
						<DlButton
							disabled={folder.saving}
							icon={<FolderIcon />}
							label="Choose TF2 folder"
							onClick={folder.choose}
						/>
					</AlertDescription>
				</Alert>
			)}
		</>
	);
}
