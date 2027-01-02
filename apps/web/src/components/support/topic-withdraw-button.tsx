"use client";

import type { TopicState } from "@hype/contracts/support-topics";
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
import { LockIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

/** The owner takes their topic back: only they and staff can read it then. */
export function TopicWithdrawButton({ number }: { number: number }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const withdraw = useSubmit(
		() => api.delete<TopicState>(`/api/support/tickets/${number}/topic`),
		{
			onSuccess: () => {
				setOpen(false);
				router.refresh();
			},
			success: "Private now. Only you and staff can read it.",
		}
	);
	return (
		<AlertDialog onOpenChange={setOpen} open={open}>
			<AlertDialogTrigger
				render={
					<Button busy={withdraw.isPending} size="sm" variant="outline" />
				}
			>
				<LockIcon /> Make private
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Make topic #{number} private?</AlertDialogTitle>
					<AlertDialogDescription>
						Other players can no longer read it or its comments. You can make it
						public again from your ticket.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction
						busy={withdraw.isPending}
						onClick={() => withdraw.mutate(undefined)}
					>
						Make private
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
