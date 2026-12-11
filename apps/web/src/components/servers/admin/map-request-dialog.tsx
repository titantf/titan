"use client";

import type { StaffMapRequest } from "@hype/contracts/staff-maps-commands";
import {
	MAP_REQUEST_NOTE_MAX,
	MAP_REQUEST_NOTE_MIN,
} from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";

/** A decision that goes with a note to the player. */
export type RequestDecision = "accepted" | "rejected" | "done";

const COPY: Record<
	RequestDecision,
	{ confirm: string; description: string; title: (map: string) => string }
> = {
	accepted: {
		confirm: "Accept request",
		description:
			"The player sees the request as accepted, with your note. Mark it done once the change is on the servers.",
		title: (map) => `Accept the request for ${map}`,
	},
	done: {
		confirm: "Mark done",
		description:
			"Use this when the change is live on the servers. The player sees the request as done, with your note.",
		title: (map) => `Mark the request for ${map} as done`,
	},
	rejected: {
		confirm: "Reject request",
		description:
			"The player sees the request as rejected and reads your note, so say why.",
		title: (map) => `Reject the request for ${map}`,
	},
};

/**
 * Accept, reject or finish a map request, with a note to the player.
 * Rejecting needs the note. Mount it with a fresh `key` per request.
 */
export function MapRequestDialog({
	request,
	decision,
	open,
	pending,
	onOpenChange,
	onConfirm,
}: {
	request: StaffMapRequest;
	decision: RequestDecision;
	open: boolean;
	pending: boolean;
	onOpenChange: (open: boolean) => void;
	onConfirm: (note: string) => void;
}) {
	const id = useId();
	const noteId = `note-${id}`;
	const copy = COPY[decision];
	const required = decision === "rejected";
	// Finishing an accepted request keeps the note the player already has.
	const [note, setNote] = useState(
		decision === "done" ? request.reviewNote : ""
	);
	const form = useFormErrors();
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => onConfirm(note.trim()),
						() => ({
							[noteId]:
								required && note.trim().length < MAP_REQUEST_NOTE_MIN
									? "Write why the request is rejected. The player reads this."
									: null,
						})
					)}
				>
					<DialogHeader>
						<DialogTitle className="leading-snug break-words">
							{copy.title(request.mapName)}
						</DialogTitle>
						<DialogDescription>{copy.description}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={noteId}>
							{required
								? "Note to the player"
								: "Note to the player (optional)"}
						</FieldLabel>
						<Textarea
							id={noteId}
							maxLength={MAP_REQUEST_NOTE_MAX}
							onChange={(e) => {
								setNote(e.target.value);
								form.clear(noteId);
							}}
							placeholder={
								required
									? "Too large for our 24 slot servers."
									: "Going into rotation this week."
							}
							rows={4}
							value={note}
							{...form.invalid(noteId)}
						/>
						{form.error(noteId)}
						<FieldDescription className="tabular-nums">
							{note.length} of {MAP_REQUEST_NOTE_MAX} characters
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							disabled={pending}
							type="submit"
							variant={decision === "rejected" ? "destructive" : "default"}
						>
							{copy.confirm}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
