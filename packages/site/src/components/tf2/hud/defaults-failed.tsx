"use client";

// TF2's own HUD could not be read: why, and Retry. The launcher's load error
// (apps/desktop load-error.tsx) looks the same.

import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CircleAlertIcon, RefreshCwIcon } from "lucide-react";

export function DefaultsFailed({
	busy,
	onRetry,
	text,
}: {
	busy: boolean;
	onRetry: () => void;
	text: string;
}) {
	return (
		<Alert role="alert">
			<CircleAlertIcon />
			<AlertTitle>HUD builder unavailable</AlertTitle>
			<AlertDescription>
				<span className="block">{text}</span>
				<Button
					className="mt-3 rounded-full"
					disabled={busy}
					onClick={onRetry}
					size="sm"
					variant="outline"
				>
					<RefreshCwIcon
						className={cn(busy && "animate-spin motion-reduce:animate-none")}
						data-icon="inline-start"
					/>
					Retry
				</Button>
			</AlertDescription>
		</Alert>
	);
}
