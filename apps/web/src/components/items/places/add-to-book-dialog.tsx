"use client";

// The question before a copy goes in the collection book (#1619): it leaves
// the inventory until it is taken out again (#1821).
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { useMutation } from "@tanstack/react-query";

import { withCurrency } from "@/components/core/currency-amount";
import {
	useActionError,
	useInvalidateWithout,
} from "@/components/inventory/hooks";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import type { BookCopy } from "./add-to-book";

export function AddToBookDialog({
	copy,
	onClose,
	onDone,
}: {
	copy: BookCopy;
	onClose: () => void;
	/** After the copy went in the book. */
	onDone?: () => void;
}) {
	const itemsGone = useInvalidateWithout();
	const add = useMutation({
		mutationFn: () =>
			api.post<{ reward: number }>(`/api/inventory/items/${copy.id}/slot`),
		onError: useActionError(),
		onSuccess: ({ reward }) => {
			toast.success(
				`${copy.name} is in your collection book${
					reward ? ` (+${formatNumber(reward)} XP)` : ""
				}.`
			);
			onClose();
			onDone?.();
			itemsGone(copy.id);
		},
	});
	return (
		<AlertDialog
			onOpenChange={(open) => (open || add.isPending ? null : onClose())}
			open
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Add to your collection book?</AlertDialogTitle>
					<AlertDialogDescription>
						Your {copy.name} moves from your inventory into the book. You can
						take it out again whenever you want. It fills its place in the book
						{copy.xp > 0
							? withCurrency(
									` and gives you at least ${formatNumber(copy.xp)} XP`
								)
							: null}
						.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={add.isPending}>Cancel</AlertDialogCancel>
					<AlertDialogAction busy={add.isPending} onClick={() => add.mutate()}>
						Add to book
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
