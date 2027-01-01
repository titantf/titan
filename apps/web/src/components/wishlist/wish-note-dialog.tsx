"use client";

// The note on one item of your wishlist (#4987): "any level", "for my Spy".
import { WISH_NOTE_MAX, type Wish } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { ArrowUpToLineIcon } from "lucide-react";
import { useState } from "react";

import { useWishNote } from "./use-own-wishlist";

export function WishNoteDialog({
	onClose,
	onTop,
	wish,
}: {
	onClose: () => void;
	/** Left out for the item that is on top already. */
	onTop?: () => void;
	wish: Pick<Wish, "item" | "note">;
}) {
	// The list shows a note before the server has it: compare with the old one.
	const [before] = useState(wish.note);
	const [note, setNote] = useState(before);
	const save = useWishNote();
	// Open until it is saved: a note that is refused is still there (#6479).
	const keep = () => {
		const text = note.trim();
		if (text === before) {
			onClose();
		} else {
			save.mutate({ itemId: wish.item.id, note: text }, { onSuccess: onClose });
		}
	};
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{wish.item.name}</DialogTitle>
					<DialogDescription>
						A short note for the friends who see your wishlist.
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-4"
					onSubmit={(event) => {
						event.preventDefault();
						keep();
					}}
				>
					<Input
						aria-label="Note"
						autoComplete="off"
						className="max-md:h-11"
						maxLength={WISH_NOTE_MAX}
						onChange={(event) => setNote(event.target.value)}
						placeholder="Any level is fine"
						value={note}
					/>
					<DialogFooter>
						{onTop ? (
							<Button
								className="max-md:h-11"
								disabled={save.isPending}
								onClick={() => {
									onTop();
									keep();
								}}
								variant="secondary"
							>
								<ArrowUpToLineIcon />
								Move to top
							</Button>
						) : null}
						<Button
							className="max-md:h-11"
							disabled={save.isPending}
							type="submit"
						>
							Save note
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
