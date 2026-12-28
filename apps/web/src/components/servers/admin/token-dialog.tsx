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
import { toast } from "@/lib/toast";

/** A new server key, shown once: a click beside it does not close it. */
export function TokenDialog({
	token,
	onClose,
}: {
	token: string | null;
	onClose: () => void;
}) {
	return (
		<Dialog
			disablePointerDismissal
			onOpenChange={(open) => (open ? null : onClose())}
			open={token !== null}
		>
			<DialogContent>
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
