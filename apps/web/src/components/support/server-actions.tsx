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
import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { useSubmit } from "./use-submit";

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
	const mutate = useSubmit(
		(cancel: boolean) =>
			api.post(
				`/api/support/startups/servers/${number}/${cancel ? "cancel" : "resume"}`
			),
		{
			onSuccess: () => router.refresh(),
			success: "Your sponsored server has been updated.",
		}
	);
	if (status === "pending_cancellation") {
		return (
			<Button
				disabled={mutate.isPending}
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
		<AlertDialog>
			<AlertDialogTrigger render={<Button size="sm" variant="destructive" />}>
				Cancel
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>
						Cancel sponsored server #{number}?
					</AlertDialogTitle>
					<AlertDialogDescription>
						The server will be removed when its next invoice expires unpaid. You
						can undo this until then.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Keep server</AlertDialogCancel>
					<AlertDialogAction onClick={() => mutate.mutate(true)}>
						Cancel server
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
