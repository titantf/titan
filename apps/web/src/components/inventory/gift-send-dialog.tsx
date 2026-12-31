"use client";

// "Send gift" on a present (#1778), like the Gift Shop: pick a player, friends
// first, and it is theirs. Whether they can get it is asked as soon as they
// are picked (apps/server/src/services/inventory/gift-send.ts).
import {
	type GiftSendCheck,
	type GiftWrapResult,
	PRESENT_NAME,
} from "@hype/contracts/gift-wrap";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { FieldError } from "@hype/ui/components/field";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GiftIcon } from "lucide-react";
import { useState } from "react";
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import type { Recipient } from "@/components/commerce/types";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { INVENTORY_KEY, useActionError, useInvalidateWithout } from "./hooks";

/** Why this player cannot get the present; asked again for each player. */
function SendProblem({
	check,
}: {
	check: {
		data?: GiftSendCheck;
		isError: boolean;
		refetch: () => unknown;
	};
}) {
	const t = useT();
	if (check.isError) {
		return (
			<FieldError>
				{t("Couldn't check whether this player takes gifts.")}{" "}
				<button
					className="underline underline-offset-2"
					onClick={() => check.refetch()}
					type="button"
				>
					{t("Try again")}
				</button>
			</FieldError>
		);
	}
	return check.data?.blocked ? (
		<FieldError>{check.data.blocked}</FieldError>
	) : null;
}

export function GiftSendDialog({
	id,
	onOpenChange,
	onSent,
	open,
}: {
	/** The present's inventory id. */
	id: string;
	onOpenChange: (open: boolean) => void;
	onSent: () => void;
	open: boolean;
}) {
	const t = useT();
	const [to, setTo] = useState<Recipient | null>(null);
	const attempt = useAttemptKey();
	const itemsGone = useInvalidateWithout();
	const refused = useActionError();
	const path = `/api/inventory/items/${id}/send-gift`;
	const check = useQuery({
		enabled: open && to !== null,
		queryFn: () => api.get<GiftSendCheck>(path, { to: to?.id ?? "" }),
		queryKey: [...INVENTORY_KEY, "item", id, "send-gift", to?.id],
	});
	const send = useMutation({
		mutationFn: (recipientId: string) => {
			const body = { recipientId };
			return api.post<GiftWrapResult>(path, body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error) => {
			attempt.settle(error);
			return refused(error);
		},
		onSuccess: ({ message }) => {
			attempt.reset();
			toast.success(message);
			onSent();
			itemsGone(id);
		},
	});
	const ready = to !== null && check.data?.blocked === null;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("Send gift")}</DialogTitle>
					<DialogDescription>
						{t(
							"{gift} goes straight to their inventory. They see it is from you, and what is inside once they unwrap it. You can't take it back.",
							{ gift: PRESENT_NAME }
						)}
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-1.5">
					<p className="font-medium text-sm">{t("To")}</p>
					<RecipientPicker onChange={setTo} value={to} />
					{to ? <SendProblem check={check} /> : null}
				</div>
				<DialogFooter>
					<Button
						busy={send.isPending || (to !== null && check.isLoading)}
						disabled={!ready}
						onClick={() => to && send.mutate(to.id)}
					>
						<GiftIcon />
						{to ? t("Send gift to {name}", { name: to.name }) : t("Send gift")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
