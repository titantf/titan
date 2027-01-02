"use client";

import type { ServerStatus } from "@hype/contracts/support";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@hype/ui/components/alert-dialog";
import { Button } from "@hype/ui/components/button";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

export function CopyButton({ value }: { value: string }) {
	const { copied, copy } = useCopied();
	return (
		<Button
			aria-label={copied ? "Copied" : "Copy"}
			onClick={async () => {
				if (await copy(value)) {
					toast.success("Copied to clipboard");
				} else {
					toast.error("Could not copy");
				}
			}}
			size="icon-xs"
			variant="ghost"
		>
			<CopyCheckIcon copied={copied} />
		</Button>
	);
}

/** Cancel (active → pending cancellation) or undo it. */
export function CancelServerButton({
	number,
	status,
}: {
	number: number;
	status: ServerStatus;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const mutate = useSubmit(
		(cancel: boolean) =>
			api.post(
				`/api/support/startups/servers/${number}/${cancel ? "cancel" : "resume"}`
			),
		{
			onSuccess: () => {
				setOpen(false);
				router.refresh();
			},
			success: "Your sponsored server has been updated.",
		}
	);
	if (status === "pending_cancellation") {
		return (
			<Button
				busy={mutate.isPending}
				onClick={() => mutate.mutate(false)}
				size="sm"
				variant="outline"
			>
				Undo cancellation
			</Button>
		);
	}
	if (status !== "active") {
		return null;
	}
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogTrigger render={<Button size="sm" variant="destructive" />}>
				Cancel
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>
						Cancel sponsored server #{number}?
					</AlertDialogTitle>
					<AlertDialogDescription>
						Your sponsor perks stop now: the server's panel closes, and the
						plugins you uploaded leave the server for good. The server itself is
						removed when its next invoice expires unpaid. You can undo this
						until then, but you have to upload your plugins again.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep server</AlertDialogCancel>
					<AlertDialogAction
						busy={mutate.isPending}
						onClick={() => mutate.mutate(true)}
					>
						Cancel server
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
