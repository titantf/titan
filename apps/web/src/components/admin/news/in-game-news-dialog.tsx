"use client";

import {
	IN_GAME_NEWS_BODY_MAX,
	IN_GAME_NEWS_TITLE_MAX,
	type StaffNewsRow,
} from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { toViewerInput } from "@/lib/utc";
import { shiftInput } from "@/lib/zoned-input";

import { MenuPreview } from "./menu-preview";
import {
	blankNews,
	DAY_MS,
	moveStart,
	NEWS_FIELD,
	type NewsFormMode,
	type NewsFormValues,
	newsFormErrors,
	newsFromRow,
	newsInput,
	newsRunAgain,
	WEEK_MS,
} from "./news-form";
import { ZonedDateTimeField } from "./utc-field";

export const GAME_NEWS_KEY = ["admin", "news", "game"] as const;

/** What the dialog is open for; `row` is the entry edited or run again. */
export type NewsEditor =
	| { mode: "new" }
	| { mode: "edit" | "again"; row: StaffNewsRow };

const COPY: Record<
	NewsFormMode,
	{ done: string; hint: string; submit: string; title: string }
> = {
	again: {
		done: "News is running again",
		hint: "Creates a new entry with the same text. The old one stays in the list as ended.",
		submit: "Run again",
		title: "Run this news again",
	},
	edit: {
		done: "News saved",
		hint: "Changes show in game as soon as the servers read the feed again.",
		submit: "Save changes",
		title: "Edit in-game news",
	},
	new: {
		done: "News created",
		hint: "Players see it in the in-game news menu between From and To.",
		submit: "Create news",
		title: "New in-game news",
	},
};

const startOf = (editor: NewsEditor): NewsFormValues => {
	if (editor.mode === "new") {
		return blankNews();
	}
	return editor.mode === "edit"
		? newsFromRow(editor.row)
		: newsRunAgain(editor.row);
};

function NewsForm({
	editor,
	onDone,
}: {
	editor: NewsEditor;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const form = useFormErrors();
	const [values, setValues] = useState<NewsFormValues>(() => startOf(editor));
	// To follows From until staff set To themselves; an edit keeps its dates.
	const [endSet, setEndSet] = useState(editor.mode === "edit");
	const copy = COPY[editor.mode];
	const stored = editor.mode === "edit" ? editor.row : undefined;

	const set = (key: keyof NewsFormValues, id: string) => (value: string) => {
		form.clear(id);
		if (key === "startsAt") {
			setValues((v) => moveStart(v, value, !endSet));
			// "To must be after From" may no longer be true.
			form.clear(NEWS_FIELD.endsAt);
			return;
		}
		if (key === "endsAt") {
			setEndSet(true);
		}
		setValues((v) => ({ ...v, [key]: value }));
	};

	const save = useMutation({
		mutationFn: () => {
			const input = newsInput(values, stored);
			if (!input) {
				throw new Error("Enter both dates.");
			}
			return stored
				? api.patch(`/api/servers/admin/news/${stored.id}`, input)
				: api.post("/api/servers/admin/news", input);
		},
		onError: (error) =>
			toast.error(
				error instanceof ApiError || error instanceof Error
					? error.message
					: "Could not save the news"
			),
		onSuccess: () => {
			toast.success(copy.done);
			queryClient.invalidateQueries({ queryKey: GAME_NEWS_KEY });
			onDone();
		},
	});

	const now = () => toViewerInput(new Date(), values.zone);
	const left = IN_GAME_NEWS_BODY_MAX - values.body.length;
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(),
				() => newsFormErrors(values)
			)}
		>
			<DialogHeader>
				<DialogTitle>{copy.title}</DialogTitle>
				<DialogDescription>{copy.hint}</DialogDescription>
			</DialogHeader>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.title}>Title</FieldLabel>
					<Input
						id={NEWS_FIELD.title}
						maxLength={IN_GAME_NEWS_TITLE_MAX}
						onChange={(e) => set("title", NEWS_FIELD.title)(e.target.value)}
						placeholder="Double XP weekend"
						required
						value={values.title}
						{...form.invalid(NEWS_FIELD.title)}
					/>
					{form.error(NEWS_FIELD.title)}
				</Field>
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.body}>Message</FieldLabel>
					<Textarea
						id={NEWS_FIELD.body}
						maxLength={IN_GAME_NEWS_BODY_MAX}
						onChange={(e) => set("body", NEWS_FIELD.body)(e.target.value)}
						placeholder={
							"Earn double XP on every server.\nFriday to Sunday, all maps."
						}
						rows={5}
						value={values.body}
						{...form.invalid(NEWS_FIELD.body)}
					/>
					<FieldDescription className="flex justify-between gap-3">
						<span>
							Break the lines yourself: the in-game menu does not wrap text.
						</span>
						<span
							className={cn(
								"shrink-0 tabular-nums",
								left <= 16 && "font-medium text-warning"
							)}
						>
							{values.body.length}/{IN_GAME_NEWS_BODY_MAX}
						</span>
					</FieldDescription>
					{form.error(NEWS_FIELD.body)}
				</Field>
				<MenuPreview body={values.body} title={values.title} />
				<Field>
					<FieldLabel htmlFor={NEWS_FIELD.link}>Link (optional)</FieldLabel>
					<Input
						id={NEWS_FIELD.link}
						inputMode="url"
						maxLength={500}
						onChange={(e) => set("link", NEWS_FIELD.link)(e.target.value)}
						placeholder="https://titan.tf/blog/…"
						value={values.link}
						{...form.invalid(NEWS_FIELD.link)}
					/>
					{form.error(NEWS_FIELD.link)}
				</Field>
				<div className="grid gap-5 sm:grid-cols-2">
					<ZonedDateTimeField
						error={form.error(NEWS_FIELD.startsAt)}
						id={NEWS_FIELD.startsAt}
						invalid={form.invalid(NEWS_FIELD.startsAt)}
						label="From"
						onChange={set("startsAt", NEWS_FIELD.startsAt)}
						quick={[
							{
								hint: "Set From to now",
								label: "Now",
								value: now,
							},
							{
								hint: "Set From to one day from now",
								label: "+1 day",
								value: () => shiftInput(now(), DAY_MS),
							},
							{
								hint: "Set From to one week from now",
								label: "+1 week",
								value: () => shiftInput(now(), WEEK_MS),
							},
						]}
						value={values.startsAt}
						zone={values.zone}
					/>
					<ZonedDateTimeField
						error={form.error(NEWS_FIELD.endsAt)}
						id={NEWS_FIELD.endsAt}
						invalid={form.invalid(NEWS_FIELD.endsAt)}
						label="To"
						onChange={set("endsAt", NEWS_FIELD.endsAt)}
						quick={[
							{
								hint: "Set To to one day after From",
								label: "From +1 day",
								value: () => shiftInput(values.startsAt, DAY_MS),
							},
							{
								hint: "Set To to one week after From",
								label: "From +1 week",
								value: () => shiftInput(values.startsAt, WEEK_MS),
							},
						]}
						value={values.endsAt}
						zone={values.zone}
					/>
				</div>
			</FieldGroup>
			<DialogFooter>
				<Button onClick={onDone} type="button" variant="secondary">
					Cancel
				</Button>
				<Button disabled={save.isPending} type="submit">
					{save.isPending ? "Saving" : copy.submit}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Create, edit or re-run one in-game news entry. `editor` null = closed. */
export function InGameNewsDialog({
	editor,
	onClose,
}: {
	editor: NewsEditor | null;
	onClose: () => void;
}) {
	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={editor !== null}
		>
			<DialogContent className="sm:max-w-xl">
				{editor ? <NewsForm editor={editor} onDone={onClose} /> : null}
			</DialogContent>
		</Dialog>
	);
}
