"use client";

import { Badge } from "@hype/ui/components/badge";
import { useMutation } from "@tanstack/react-query";
import { ShieldCheckIcon } from "lucide-react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/**
 * "Active", or for a suspended server: since when, why, and the button that
 * lifts the suspension.
 */
export function SuspensionStatus({
	onSaved,
	serverId,
	suspendedAt,
	suspendReason,
}: {
	onSaved: () => void;
	serverId: string;
	suspendedAt?: string | null;
	suspendReason?: string;
}) {
	const unsuspend = useMutation({
		mutationFn: () =>
			api.post(`/api/game/v1/admin/servers/${serverId}/unsuspend`),
		onSuccess: () => {
			toast.success("Server unsuspended");
			onSaved();
		},
	});
	if (!suspendedAt) {
		return <Badge variant="secondary">Active</Badge>;
	}
	return (
		<>
			<Badge variant="destructive">
				<RelativeTime date={suspendedAt} prefix="Suspended" />
			</Badge>
			<span className="text-muted-foreground text-xs">{suspendReason}</span>
			<ConfirmButton
				confirmLabel="Unsuspend"
				description="The server's token accepts events again. Budgets and abuse counters are unchanged."
				disabled={unsuspend.isPending}
				label="Unsuspend"
				onConfirm={() => unsuspend.mutate()}
				size="icon-xs"
				title="Unsuspend this server?"
				variant="ghost"
			>
				<ShieldCheckIcon />
			</ConfirmButton>
		</>
	);
}
