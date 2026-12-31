"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { errorMessage, ReasonDialog } from "./client";

const NOUN_LABEL = { submission: "Submission", vote: "Vote" } as const;

/**
 * The review toolbar of a vote or submission: Edit (link), Accept (votes only:
 * staff vote on submissions) and Close (asks for a reason), each shown only
 * when `permissions` allow it. After one press the others wait until the page
 * has the new state, so nothing is sent twice. `apiPath`
 * is the item's API path (`/api/workshop/votes/<id>`); `children` adds more
 * actions at the end.
 */
export function ReviewActions({
	apiPath,
	children,
	closeDescription,
	editHref,
	noun,
	onChanged,
	permissions,
}: {
	apiPath: string;
	children?: ReactNode;
	closeDescription?: string;
	editHref: string;
	noun: keyof typeof NOUN_LABEL;
	/** Loads the new state; the buttons wait for the promise. */
	onChanged: () => unknown;
	permissions: { canAccept?: boolean; canClose: boolean; canEdit: boolean };
}) {
	const label = NOUN_LABEL[noun];
	const accept = useMutation({
		mutationFn: () => api.post(`${apiPath}/accept`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success(`${label} accepted.`);
			return onChanged();
		},
	});
	const close = useMutation({
		mutationFn: (reason: string) => api.post(`${apiPath}/close`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success(`${label} closed.`);
			return onChanged();
		},
	});
	return (
		<div className="flex flex-wrap gap-2">
			{permissions.canEdit ? (
				<Link
					className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
					href={editHref as Route}
				>
					<PencilIcon />
					Edit
				</Link>
			) : null}
			{permissions.canAccept ? (
				<Button
					busy={accept.isPending}
					disabled={close.isPending}
					onClick={() => accept.mutate()}
					size="sm"
					variant="outline"
				>
					<CheckIcon />
					Accept
				</Button>
			) : null}
			{permissions.canClose ? (
				<ReasonDialog
					confirmLabel={`Close ${noun}`}
					description={closeDescription}
					onConfirm={(reason) => close.mutateAsync(reason)}
					pending={close.isPending || accept.isPending}
					title={`Close ${noun}`}
					trigger={
						<Button disabled={accept.isPending} size="sm" variant="destructive">
							<XIcon />
							Close
						</Button>
					}
				/>
			) : null}
			{children}
		</div>
	);
}
