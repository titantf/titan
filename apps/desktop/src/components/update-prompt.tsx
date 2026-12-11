import { Button } from "@hype/ui/components/button";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useCommand } from "../lib/queries";
import { errorCode, errorMessage } from "../lib/tauri";
import { useUpdateStatus } from "../lib/updates";

/** Restart is refused while a pack install or backup runs (`BUSY`). */
const isBusy = (error: unknown) => errorCode(error) === "BUSY";

/** "Restart to update": installs the downloaded update and reopens the app. */
export function useRestartToUpdate() {
	return useCommand("install_update", [], {
		error: (error) => {
			if (isBusy(error)) {
				toast.error(
					`Can't restart yet: ${errorMessage(error)}. Restart when it's done.`
				);
			}
		},
		quiet: isBusy,
	});
}

/**
 * The small prompt shown once an update has downloaded in the background.
 * "Later" hides it for that version until the next start; Settings keeps
 * the restart button.
 */
export function UpdatePrompt() {
	const status = useUpdateStatus().data;
	const restart = useRestartToUpdate();
	const [dismissed, setDismissed] = useState<string | null>(null);
	if (status?.phase !== "ready" || dismissed === status.version) {
		return null;
	}
	return (
		<section
			aria-label="Update ready"
			aria-live="polite"
			className="bg-popover text-popover-foreground fixed right-5 bottom-5 z-50 flex w-[340px] gap-3 rounded-2xl border p-4 shadow-lg"
		>
			<span className="bg-brand text-brand-foreground flex size-9 shrink-0 items-center justify-center rounded-full">
				<DownloadIcon className="size-4" />
			</span>
			<div className="min-w-0 flex-1">
				<h2 className="text-sm leading-9 font-semibold">Update ready</h2>
				<p className="text-muted-foreground text-xs">
					Titan Desktop {status.version} is downloaded. Restart to update, it
					takes a few seconds.
				</p>
				<div className="mt-3 flex justify-end gap-2">
					<Button
						onClick={() => setDismissed(status.version)}
						size="sm"
						variant="ghost"
					>
						Later
					</Button>
					<Button
						disabled={restart.isPending}
						onClick={() => restart.mutate(undefined)}
						size="sm"
					>
						Restart to update
					</Button>
				</div>
			</div>
		</section>
	);
}
