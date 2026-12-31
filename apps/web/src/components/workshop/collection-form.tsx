"use client";

import {
	type CollectionBody,
	type CollectionDetail,
	type CollectionEditBody,
	type CollectionVisibility,
	WORKSHOP_COLLECTION_DESCRIPTION_MAX,
	WORKSHOP_COLLECTION_TITLE_MAX,
} from "@hype/contracts/workshop-social";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { SendError } from "@/components/core/send-error";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changedFields } from "@/lib/changed-fields";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { toast } from "@/lib/toast";
import { socialErrorToast } from "./social-feedback";

const VISIBILITY: {
	hint: string;
	label: string;
	value: CollectionVisibility;
}[] = [
	{
		hint: "Listed on the Collections page and reachable from your profile.",
		label: "Public",
		value: "public",
	},
	{
		hint: "Only people with the link can open it. It is not listed anywhere.",
		label: "Unlisted",
		value: "unlisted",
	},
];

const HTTP_URL = /^https?:\/\/\S+$/i;

/**
 * Create or edit a collection: title, Markdown description, an optional
 * cover and who can find it. Items are added from submission pages and
 * ordered on the collection's own page.
 */
export function CollectionForm({ initial }: { initial?: CollectionDetail }) {
	const router = useRouter();
	const form = useFormErrors();
	const editing = initial?.collection;
	const { data: me } = useMe();
	const attempt = useAttemptKey();
	const [title, setTitle] = useState(editing?.title ?? "");
	const [description, setDescription] = useState(editing?.description ?? "");
	const [cover, setCover] = useState(editing?.coverUrl ?? "");
	const [visibility, setVisibility] = useState<CollectionVisibility>(
		editing?.visibility ?? "public"
	);
	const typed = { cover, description, title, visibility };
	// What the form opened with: an edit sends only what differs from it, so an
	// old tab does not undo what was saved in another (#6095).
	const [opened] = useState(typed);
	const [version] = useState(() => draftVersion(opened));
	const clearDraft = useKeptDraft(
		draftKey(
			"collection-draft",
			me?.user.id,
			editing ? `${editing.id}:${version}` : ""
		),
		typed,
		(kept) => {
			setCover(kept.cover);
			setDescription(kept.description);
			setTitle(kept.title);
			setVisibility(kept.visibility);
		}
	);
	const queryClient = useQueryClient();
	const save = useMutation({
		mutationFn: (body: CollectionBody) =>
			editing
				? api.patch<{ id: string }>(
						`/api/workshop/collections/${editing.id}`,
						changedFields<CollectionEditBody>(body, opened)
					)
				: api.post<{ id: string }>("/api/workshop/collections", body, {
						idempotencyKey: attempt.keyFor(body),
					}),
		onError: (error) => {
			attempt.settle(error);
			socialErrorToast(error);
		},
		onSuccess: ({ id }) => {
			attempt.reset();
			clearDraft();
			toast.success(editing ? "Collection saved." : "Collection created.");
			// The page would show the copy it kept from before the edit.
			queryClient.removeQueries({ queryKey: ["workshop", "collection", id] });
			router.push(`/workshop/collections/${id}` as Route);
			router.refresh();
		},
	});
	const back = (
		editing ? `/workshop/collections/${editing.id}` : "/workshop/collections"
	) as Route;
	return (
		<form
			className="max-w-2xl space-y-6"
			noValidate
			onSubmit={form.onSubmit(
				() =>
					save.mutate({
						cover: cover.trim(),
						description,
						title: title.trim(),
						visibility,
					}),
				() => ({
					"collection-cover":
						!cover.trim() || HTTP_URL.test(cover.trim())
							? null
							: "Enter a full image URL (https://…) or leave it empty.",
					"collection-description":
						description.length <= WORKSHOP_COLLECTION_DESCRIPTION_MAX
							? null
							: `Use at most ${WORKSHOP_COLLECTION_DESCRIPTION_MAX} characters.`,
					"collection-title": title.trim()
						? null
						: "Give the collection a title.",
				})
			)}
		>
			<Field>
				<FieldLabel htmlFor="collection-title">Title</FieldLabel>
				<Input
					id="collection-title"
					maxLength={WORKSHOP_COLLECTION_TITLE_MAX}
					onChange={(e) => {
						setTitle(e.target.value);
						form.clear("collection-title");
					}}
					placeholder="For example: MvM night essentials"
					value={title}
					{...form.invalid("collection-title")}
				/>
				{form.error("collection-title")}
			</Field>
			<Field>
				<FieldLabel htmlFor="collection-description">Description</FieldLabel>
				<MarkdownEditor
					id="collection-description"
					onChange={(value) => {
						setDescription(value);
						form.clear("collection-description");
					}}
					placeholder="What is in it, and who is it for? Markdown works."
					rows={6}
					value={description}
				/>
				{form.error("collection-description")}
			</Field>
			<Field>
				<FieldLabel htmlFor="collection-cover">
					Cover image (optional)
				</FieldLabel>
				<PictureField
					id="collection-cover"
					maxLength={2048}
					onChange={(address) => {
						setCover(address);
						form.clear("collection-cover");
					}}
					type="text"
					value={cover}
					{...form.invalid("collection-cover")}
				/>
				{form.error("collection-cover")}
				<FieldDescription>
					Leave it empty and the collection shows the thumbnails of its first
					four items.
				</FieldDescription>
			</Field>
			<fieldset className="space-y-2">
				<legend className="mb-2 font-medium text-sm">Who can find it</legend>
				<RadioGroup
					onValueChange={(value) =>
						setVisibility(value === "unlisted" ? "unlisted" : "public")
					}
					value={visibility}
				>
					{VISIBILITY.map((option) => (
						<Label
							className="flex items-start gap-3 rounded-lg bg-tint p-3 font-normal has-data-checked:bg-tint-strong"
							key={option.value}
						>
							<RadioGroupItem className="mt-0.5" value={option.value} />
							<span className="space-y-0.5">
								<span className="block font-medium">{option.label}</span>
								<span className="block text-muted-foreground text-xs">
									{option.hint}
								</span>
							</span>
						</Label>
					))}
				</RadioGroup>
			</fieldset>
			{form.summary()}
			<SendError error={save.error} />
			<div className="flex flex-wrap gap-2">
				<Button busy={save.isPending} type="submit">
					{editing ? "Save changes" : "Create collection"}
				</Button>
				<Link
					className={cn(buttonVariants({ variant: "ghost" }))}
					href={back}
					onClick={clearDraft}
				>
					Cancel
				</Link>
			</div>
		</form>
	);
}
