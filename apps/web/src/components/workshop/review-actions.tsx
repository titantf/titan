"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { useReloadAfterAnswer } from "@/hooks/use-reload-after-answer";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { errorMessage } from "./client";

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
	const { reload, reloading } = useReloadAfterAnswer(onChanged);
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
			reload();
		},
	});
	const closing = close.isPending || reloading;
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
					disabled={closing}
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
					destructive
					onConfirm={(reason) => close.mutateAsync(reason)}
					optional
					pending={closing || accept.isPending}
					title={`Close ${noun}`}
					trigger={
						<Button
							busy={closing}
							disabled={accept.isPending}
							size="sm"
							variant="destructive"
						>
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
