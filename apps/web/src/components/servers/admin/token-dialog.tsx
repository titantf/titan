"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { useAskBeforeClose } from "@/components/core/ask-before-close";
import { toast } from "@/lib/toast";

/** A new server key, shown once: a click beside it asks first. */
export function TokenDialog({
	token,
	onClose,
}: {
	token: string | null;
	onClose: () => void;
}) {
	const ask = useAskBeforeClose({
		always: true,
		confirmLabel: "Close",
		description: "The token is not shown again.",
		onOpenChange: (open) => (open ? null : onClose()),
		title: "Did you copy the token?",
	});
	return (
		<Dialog onOpenChange={ask.onOpenChange} open={token !== null}>
			<DialogContent>
				{ask.question}
				<DialogHeader>
					<DialogTitle>Plugin token</DialogTitle>
					<DialogDescription>
						Copy it into the server plugin config now — it will not be shown
						again. The plugin sends it as <code>Authorization: Bearer …</code>.
					</DialogDescription>
				</DialogHeader>
				<Input
					aria-label="Server token"
					className="font-mono text-xs"
					readOnly
					value={token ?? ""}
				/>
				<DialogFooter>
					<Button
						onClick={async () => {
							try {
								await navigator.clipboard.writeText(token ?? "");
								toast.success("Copied");
							} catch {
								toast.error("Copy failed");
							}
						}}
					>
						Copy
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
