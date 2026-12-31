"use client";

import { GROUP_CHAT_NAME_MAX } from "@hype/contracts/group-chats-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { toast } from "@/lib/toast";

import { useEditGroup } from "./group-actions";
import { GroupPictureField, TOUCH, useGroupPicture } from "./group-picture";
import type { ChatCard } from "./group-queries";
import { nameProblem } from "./group-text";

/** Every member can change the name and picture of a group. Mount it open. */
export function EditGroupDialog({
	chat,
	onClose,
}: {
	chat: ChatCard;
	onClose: () => void;
}) {
	const id = useId();
	const ids = { name: `${id}-name`, picture: `${id}-picture` };
	// Another member can rename the group while this is open: the field follows,
	// and only a name typed here is sent (#5315).
	const [edited, setEdited] = useState<string | null>(null);
	const name = edited ?? chat.name;
	const art = useGroupPicture(chat.picture);
	const form = useFormErrors();
	const save = useEditGroup(chat);
	const close = () => {
		if (!save.isPending) {
			art.discard();
			onClose();
		}
	};
	const send = () => {
		if (art.pending) {
			return;
		}
		const typed = name.trim();
		const renamed = edited !== null && typed !== chat.name;
		if (!renamed && art.pictureId === undefined) {
			onClose();
			return;
		}
		save.mutate(
			{
				...(renamed ? { name: typed } : {}),
				...(art.pictureId === undefined ? {} : { pictureId: art.pictureId }),
			},
			{
				onError: art.failed,
				onSuccess: () => {
					toast.success("The group is saved.");
					onClose();
				},
			}
		);
	};
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : close())} open>
			<DialogContent>
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(send, () => ({
						[ids.name]: nameProblem(name),
					}))}
				>
					<DialogHeader>
						<DialogTitle>Name and picture</DialogTitle>
						<DialogDescription>
							Everyone in the group sees the change.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={ids.name}>Name</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.name}
							maxLength={GROUP_CHAT_NAME_MAX}
							onChange={(e) => {
								setEdited(e.target.value);
								form.clear(ids.name);
							}}
							value={name}
							{...form.invalid(ids.name)}
						/>
						{form.error(ids.name)}
					</Field>
					<GroupPictureField
						art={art}
						disabled={save.isPending}
						id={ids.picture}
						name={name}
					/>
					<DialogFooter>
						<Button
							className={TOUCH}
							disabled={save.isPending}
							onClick={close}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							busy={save.isPending}
							className={TOUCH}
							disabled={art.pending}
							type="submit"
						>
							{save.isPending ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
