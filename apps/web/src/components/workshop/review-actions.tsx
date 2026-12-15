"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, PencilIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { errorMessage, ReasonDialog } from "./client";

const NOUN_LABEL = { submission: "Submission", vote: "Vote" } as const;

/**
 * The review toolbar of a vote or submission: Edit (link), Accept and Close
 * (asks for a reason), each shown only when `permissions` allow it. `apiPath`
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
	onChanged: () => void;
	permissions: { canAccept: boolean; canClose: boolean; canEdit: boolean };
}) {
	const label = NOUN_LABEL[noun];
	const accept = useMutation({
		mutationFn: () =>
			api.post<{ result: string; tickets?: number }>(`${apiPath}/accept`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (res) => {
			toast.success(
				res.tickets
					? `${label} accepted. +${countLabel(res.tickets, "ticket")} to the author.`
					: `${label} accepted.`
			);
			onChanged();
		},
	});
	const close = useMutation({
		mutationFn: (reason: string) => api.post(`${apiPath}/close`, { reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success(`${label} closed.`);
			onChanged();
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
					disabled={accept.isPending}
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
					onConfirm={(reason) => close.mutate(reason)}
					pending={close.isPending}
					title={`Close ${noun}`}
					trigger={
						<Button size="sm" variant="destructive">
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
