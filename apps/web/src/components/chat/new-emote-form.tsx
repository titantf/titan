"use client";

import type { CreatedEmote, EmoteQuota } from "@hype/contracts/chat";
import {
	EMOTE_DESCRIPTION_MAX,
	EMOTE_NAME_MAX,
	EMOTE_NAME_RE,
} from "@hype/contracts/chat-limits";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { mediaUploadStatusQuery } from "@/lib/media-upload";
import { toast } from "@/lib/toast";
import { EmoteImage } from "./emote-text";

/** Create-emote card (legacy emotes.php "New emote"). */
export function NewEmoteForm({
	quota,
	onCreated,
}: {
	quota: EmoteQuota;
	onCreated: () => void;
}) {
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const uploads = useQuery(mediaUploadStatusQuery).data?.enabled === true;
	const [image, setImage] = useState("");
	const full = quota.used >= quota.limit;
	const attempt = useAttemptKey();
	const create = useMutation({
		mutationFn: () => {
			const body = { description, image, name };
			return api.post<CreatedEmote>("/api/chat/emotes", body, {
				idempotencyKey: attempt.keyFor(body),
			});
		},
		onError: (error) => {
			const messages: Record<string, string> = {
				EMOTE_EXISTS: "An emote with that name already exists.",
				EMOTE_LIMIT: "You have reached your emote limit.",
				VALIDATION_ERROR:
					"Check the name (letters and numbers) and the picture.",
			};
			toast.error(
				(error instanceof ApiError && messages[error.code]) || error.message
			);
		},
		onSuccess: () => {
			attempt.reset();
			toast.success("Emote created.");
			setName("");
			setDescription("");
			setImage("");
			onCreated();
		},
	});
	const cleanName = name.replaceAll(":", "").trim();
	const validName = cleanName === "" || EMOTE_NAME_RE.test(cleanName);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		// In the emotes dialog React hands this on to the form the dialog was
		// opened from: adding an emote must not send that message.
		e.stopPropagation();
		if (!(cleanName && image)) {
			toast.error("Name and image are required.");
			return;
		}
		create.mutate();
	};
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>New emote</CardTitle>
				<CardDescription>
					{quota.used}/{quota.limit} used
				</CardDescription>
			</CardHeader>
			<CardContent>
				<form onSubmit={submit}>
					<FieldGroup>
						<Field data-invalid={!validName || undefined}>
							<FieldLabel htmlFor="emote-name">Name</FieldLabel>
							<Input
								aria-invalid={!validName || undefined}
								id="emote-name"
								maxLength={EMOTE_NAME_MAX}
								onChange={(e) => setName(e.target.value)}
								placeholder="thonk"
								value={name}
							/>
							<FieldDescription>
								Used as the trigger text. Letters and numbers only; colons are
								not required.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="emote-description">Description</FieldLabel>
							<Textarea
								id="emote-description"
								maxLength={EMOTE_DESCRIPTION_MAX}
								onChange={(e) => setDescription(e.target.value)}
								placeholder="(Optional) This is my wonderful creation."
								rows={4}
								value={description}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="emote-image">Image</FieldLabel>
							<div className="flex items-center gap-2">
								<PictureField
									className="flex-1"
									id="emote-image"
									maxLength={500}
									onChange={setImage}
									placeholder="https://…/emote.png"
									preview={false}
									value={image}
								/>
								{image.startsWith("https://") ? (
									<EmoteImage className="size-8" name="preview" src={image} />
								) : null}
							</div>
							<FieldDescription>
								{uploads
									? "Upload a picture, or give an https link to one."
									: "Link (https) to the image you want to use."}
							</FieldDescription>
						</Field>
						<Button
							disabled={full || create.isPending}
							type="submit"
							variant={full ? "destructive" : "default"}
						>
							{create.isPending ? <Spinner /> : null}
							{full ? "Add emote (full)" : "Add emote"}
						</Button>
					</FieldGroup>
				</form>
			</CardContent>
		</Card>
	);
}
