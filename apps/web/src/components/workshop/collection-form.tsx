"use client";

import type {
	CollectionBody,
	CollectionDetail,
	CollectionVisibility,
} from "@hype/contracts/workshop-social";
import {
	WORKSHOP_COLLECTION_DESCRIPTION_MAX,
	WORKSHOP_COLLECTION_TITLE_MAX,
} from "@hype/contracts/workshop-social";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { MarkdownEditor } from "./client";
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

const HTTP_URL = /^[Hh][Tt][Tt][Pp][Ss]?:\/\/\S+$/u;

/**
 * Create or edit a collection: title, Markdown description, an optional
 * cover and who can find it. Items are added from submission pages and
 * ordered on the collection's own page.
 */
export function CollectionForm({ initial }: { initial?: CollectionDetail }) {
	const router = useRouter();
	const form = useFormErrors();
	const editing = initial?.collection;
	const [title, setTitle] = useState(editing?.title ?? "");
	const [description, setDescription] = useState(editing?.description ?? "");
	const [cover, setCover] = useState(editing?.coverUrl ?? "");
	const [visibility, setVisibility] = useState<CollectionVisibility>(
		editing?.visibility ?? "public"
	);
	const save = useMutation({
		mutationFn: (body: CollectionBody) =>
			editing
				? api.patch<{ id: string }>(
						`/api/workshop/collections/${editing.id}`,
						body
					)
				: api.post<{ id: string }>("/api/workshop/collections", body),
		onError: socialErrorToast,
		onSuccess: ({ id }) => {
			toast.success(editing ? "Collection saved." : "Collection created.");
			router.push(`/workshop/collections/${id}` as Route);
			router.refresh();
		},
	});
	const back: Route = editing
		? (`/workshop/collections/${editing.id}` as Route)
		: "/workshop/collections";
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
				<Input
					id="collection-cover"
					inputMode="url"
					maxLength={2048}
					onChange={(e) => {
						setCover(e.target.value);
						form.clear("collection-cover");
					}}
					placeholder="https://"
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
				<legend className="mb-2 text-sm font-medium">Who can find it</legend>
				<RadioGroup
					onValueChange={(value) =>
						setVisibility(value === "unlisted" ? "unlisted" : "public")
					}
					value={visibility}
				>
					{VISIBILITY.map((option) => (
						<Label
							className="bg-tint has-data-checked:bg-tint-strong flex items-start gap-3 rounded-lg p-3 font-normal"
							key={option.value}
						>
							<RadioGroupItem className="mt-0.5" value={option.value} />
							<span className="space-y-0.5">
								<span className="block font-medium">{option.label}</span>
								<span className="text-muted-foreground block text-xs">
									{option.hint}
								</span>
							</span>
						</Label>
					))}
				</RadioGroup>
			</fieldset>
			{form.summary()}
			<div className="flex flex-wrap gap-2">
				<Button disabled={save.isPending} type="submit">
					{editing ? "Save changes" : "Create collection"}
				</Button>
				<Link className={cn(buttonVariants({ variant: "ghost" }))} href={back}>
					Cancel
				</Link>
			</div>
		</form>
	);
}
