"use client";

import type { StaffForumCategory } from "@hype/contracts/staff-content";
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
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { useId, useState } from "react";

import { hexColor } from "@/components/forum/author-chip";
import { useFormErrors } from "@/hooks/use-form-errors";
import type { CategoryDraft } from "./category-form";
import {
	cleanColor,
	colorError,
	DESCRIPTION_MAX,
	ICON_MAX,
	NAME_MAX,
	toDraft,
} from "./category-form";

function Form({
	initial,
	saving,
	onCancel,
	onSave,
}: {
	initial: StaffForumCategory | null;
	saving: boolean;
	onCancel: () => void;
	onSave: (draft: CategoryDraft) => void;
}) {
	const id = useId();
	const field = {
		color: `category-color-${id}`,
		description: `category-description-${id}`,
		icon: `category-icon-${id}`,
		name: `category-name-${id}`,
	};
	const [draft, setDraft] = useState<CategoryDraft>(() => toDraft(initial));
	const form = useFormErrors();
	const set = (key: keyof CategoryDraft, value: string) =>
		setDraft((d) => ({ ...d, [key]: value }));
	const checkColor = () => {
		if (initial?.color && !cleanColor(draft.color)) {
			return "A colour cannot be taken away once it is set. Enter a hex colour.";
		}
		return colorError(draft.color);
	};
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => onSave(draft),
				() => ({
					[field.color]: checkColor(),
					[field.name]: draft.name.trim() ? null : "Give the category a name.",
				})
			)}
		>
			<DialogHeader>
				<DialogTitle>{initial ? "Edit category" : "Add category"}</DialogTitle>
				<DialogDescription>
					{initial
						? "Threads keep the category; they show the new name and colour."
						: "Players can pick it when they start a thread. It is added at the end of the list."}
				</DialogDescription>
			</DialogHeader>
			<Field>
				<FieldLabel htmlFor={field.name}>Name</FieldLabel>
				<Input
					id={field.name}
					maxLength={NAME_MAX}
					onChange={(e) => {
						set("name", e.target.value);
						form.clear(field.name);
					}}
					value={draft.name}
					{...form.invalid(field.name)}
				/>
				{form.error(field.name)}
			</Field>
			<Field>
				<FieldLabel htmlFor={field.color}>Colour</FieldLabel>
				<div className="flex items-center gap-2">
					<span
						aria-hidden
						className="bg-tint-strong size-8 shrink-0 rounded-lg"
						style={{ backgroundColor: hexColor(cleanColor(draft.color)) }}
					/>
					<Input
						autoCapitalize="off"
						autoComplete="off"
						className="tabular-nums"
						id={field.color}
						maxLength={9}
						onChange={(e) => {
							set("color", e.target.value);
							form.clear(field.color);
						}}
						placeholder="3b82f6"
						spellCheck={false}
						value={draft.color}
						{...form.invalid(field.color)}
					/>
				</div>
				<FieldDescription>
					Hex value, with or without #. Shown as a dot next to the name.
				</FieldDescription>
				{form.error(field.color)}
			</Field>
			<Field>
				<FieldLabel htmlFor={field.description}>Description</FieldLabel>
				<Textarea
					id={field.description}
					maxLength={DESCRIPTION_MAX}
					onChange={(e) => set("description", e.target.value)}
					rows={3}
					value={draft.description}
				/>
				<FieldDescription>
					One or two sentences about what belongs here. Optional.
				</FieldDescription>
			</Field>
			<Field>
				<FieldLabel htmlFor={field.icon}>Icon</FieldLabel>
				<Input
					autoCapitalize="off"
					autoComplete="off"
					id={field.icon}
					maxLength={ICON_MAX}
					onChange={(e) => set("icon", e.target.value)}
					spellCheck={false}
					value={draft.icon}
				/>
				<FieldDescription>
					Icon name from the old site. Kept with the category; the forum does
					not show it today. Optional.
				</FieldDescription>
			</Field>
			<DialogFooter>
				<Button onClick={onCancel} type="button" variant="secondary">
					Cancel
				</Button>
				<Button disabled={saving} type="submit">
					{initial ? "Save category" : "Add category"}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Create a category (`category` null) or edit one. */
export function CategoryDialog({
	category,
	open,
	saving,
	onOpenChange,
	onSave,
}: {
	category: StaffForumCategory | null;
	open: boolean;
	saving: boolean;
	onOpenChange: (open: boolean) => void;
	onSave: (draft: CategoryDraft) => void;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<Form
					initial={category}
					key={category?.id ?? "new"}
					onCancel={() => onOpenChange(false)}
					onSave={onSave}
					saving={saving}
				/>
			</DialogContent>
		</Dialog>
	);
}
