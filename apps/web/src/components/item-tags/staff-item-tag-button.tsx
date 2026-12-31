"use client";

// Staff take a player's own name or description off an item (#1358), from the
// item window. Everyone else sees nothing here; the server checks the role too.
import { hasRole } from "@hype/auth/role-rank";
import type { ItemTagKind } from "@hype/contracts/item-tags";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	toastError,
	useInvalidateInventory,
} from "@/components/inventory/hooks";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";

import { takeDownItemTag } from "./item-tag-api";

/** "Remove name" or "Remove description", for moderators and up. */
export function StaffItemTagButton({
	itemId,
	kind,
	text,
}: {
	itemId: string;
	kind: ItemTagKind;
	/** The text as shown, in quotes. */
	text: string;
}) {
	const { data: me } = useMe();
	const invalidate = useInvalidateInventory();
	const remove = useMutation({
		mutationFn: (reason: string) => takeDownItemTag(kind, itemId, reason),
		onError: toastError,
		onSuccess: ({ message }) => {
			toast.success(message);
			invalidate();
		},
	});
	if (!hasRole(roleOf(me), "mod")) {
		return null;
	}
	return (
		<ReasonDialog
			confirmLabel={`Remove ${kind}`}
			description={`${text} is taken off this player's item. They are told the reason, and the tag is not given back.`}
			destructive
			onConfirm={(reason) => remove.mutateAsync(reason)}
			title={`Remove this item's ${kind}?`}
			trigger={
				<Button
					busy={remove.isPending}
					className="self-start"
					size="sm"
					variant="destructive"
				/>
			}
		>
			<Trash2Icon />
			Remove {kind}
		</ReasonDialog>
	);
}
