import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import type { ReactNode } from "react";

/** A notice in a form about a save that needs a decision, with its button. */
export function ActionNotice({
	action,
	busy,
	children,
	onAction,
	title,
}: {
	action: string;
	busy?: boolean;
	children: ReactNode;
	onAction: () => void;
	title: string;
}) {
	return (
		<Alert role="alert">
			<AlertTitle>{title}</AlertTitle>
			<AlertDescription>
				<div>{children}</div>
				<Button
					busy={busy}
					className="mt-2"
					onClick={onAction}
					size="sm"
					type="button"
					variant="outline"
				>
					{action}
				</Button>
			</AlertDescription>
		</Alert>
	);
}
