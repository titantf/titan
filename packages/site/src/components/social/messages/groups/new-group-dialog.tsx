"use client";

import {
	GROUP_CHAT_MAX_MEMBERS,
	GROUP_CHAT_NAME_MAX,
} from "@hype/contracts/group-chats-limits";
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
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { useCreateGroup } from "./group-actions";
import { GroupPictureField, TOUCH, useGroupPicture } from "./group-picture";
import { addedText, chatAddress, nameProblem } from "./group-text";
import { type PickablePlayer, PlayerPicker } from "./player-picker";

const NOBODY: ReadonlySet<string> = new Set();

/** Starts a group: its name, its picture and who is in it. Mount it open. */
export function NewGroupDialog({ onClose }: { onClose: () => void }) {
	const id = useId();
	const ids = {
		form: `${id}-form`,
		name: `${id}-name`,
		picture: `${id}-picture`,
		players: `${id}-players`,
	};
	const router = useRouter();
	const [name, setName] = useState("");
	const [players, setPlayers] = useState<PickablePlayer[]>([]);
	const art = useGroupPicture(null);
	const form = useFormErrors();
	const attempt = useAttemptKey();
	const create = useCreateGroup();
	const close = () => {
		if (!create.isPending) {
			art.discard();
			onClose();
		}
	};
	const send = () => {
		if (art.pending) {
			return;
		}
		const body = {
			name: name.trim(),
			players: players.map(({ steamId }) => steamId),
			...(art.pictureId ? { pictureId: art.pictureId } : {}),
		};
		create.mutate(
			{ body, key: attempt.keyFor(body) },
			{
				onError: (error) => {
					attempt.settle(error);
					art.failed(error);
				},
				onSuccess: (result) => {
					const names = new Map(
						players.map((player) => [player.steamId, player.name])
					);
					toast.success(addedText(result, names));
					onClose();
					router.push(chatAddress(result.id) as Route);
				},
			}
		);
	};
	const checks = () => ({
		[ids.name]: nameProblem(name),
		[ids.players]: players.length > 0 ? null : "Pick at least one player.",
	});
	return (
		<Dialog onOpenChange={(open) => (open ? undefined : close())} open>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>New group</DialogTitle>
					<DialogDescription>
						Up to {GROUP_CHAT_MAX_MEMBERS} players. Some are in at once, others
						get an invite first.
					</DialogDescription>
				</DialogHeader>
				{/* The search below is outside the form: Enter there sends nothing. */}
				<form
					className="grid gap-4"
					id={ids.form}
					noValidate
					onSubmit={form.onSubmit(send, checks)}
				>
					<Field>
						<FieldLabel htmlFor={ids.name}>Name</FieldLabel>
						<Input
							autoComplete="off"
							id={ids.name}
							maxLength={GROUP_CHAT_NAME_MAX}
							onChange={(e) => {
								setName(e.target.value);
								form.clear(ids.name);
							}}
							value={name}
							{...form.invalid(ids.name)}
						/>
						{form.error(ids.name)}
					</Field>
					<GroupPictureField
						art={art}
						disabled={create.isPending}
						id={ids.picture}
						name={name}
					/>
				</form>
				<section
					aria-label="Players"
					className="space-y-2 outline-none"
					id={ids.players}
					tabIndex={-1}
				>
					<PlayerPicker
						exclude={NOBODY}
						max={GROUP_CHAT_MAX_MEMBERS - 1}
						onChange={(next) => {
							setPlayers(next);
							form.clear(ids.players);
						}}
						picked={players}
					/>
					{form.error(ids.players)}
				</section>
				<DialogFooter>
					<Button
						className={TOUCH}
						disabled={create.isPending}
						onClick={close}
						type="button"
						variant="outline"
					>
						Cancel
					</Button>
					<Button
						busy={create.isPending}
						className={TOUCH}
						disabled={art.pending}
						form={ids.form}
						type="submit"
					>
						{create.isPending ? "Starting…" : "Start group"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
