"use client";

import {
	STAFF_UPDATE_BODY_MAX,
	STAFF_UPDATE_LINK_MAX,
	STAFF_UPDATE_TITLE_MAX,
	type StaffUpdateRow,
} from "@hype/contracts/staff-updates";
import { UPDATE_SUMMARY_MAX } from "@hype/contracts/updates-limits";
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
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { ApiError, api } from "@/lib/api-client";
import { draftKey } from "@/lib/form-draft";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { toViewerInput } from "@/lib/utc";
import { shiftInput } from "@/lib/zoned-input";

import { FilterChips } from "../kit/controls";
import {
	blankUpdate,
	DAY_MS,
	moveDate,
	TYPE_OPTIONS,
	UPDATE_FIELD,
	type UpdateFormValues,
	updateFormErrors,
	updateFromRow,
	updateInput,
	WEEK_MS,
} from "./update-form";
import { ZonedDateTimeField } from "./utc-field";

export const STAFF_UPDATES_KEY = ["admin", "updates"] as const;

/** What the dialog is open for; `row` is the update being edited. */
export type UpdateEditor =
	| { mode: "new" }
	| { mode: "edit"; row: StaffUpdateRow };

type SwitchKey =
	| "dated"
	| "discord"
	| "email"
	| "game"
	| "hidden"
	| "launcher"
	| "site";

/** One switch with its words, and a line under it when that helps. */
function SwitchRow({
	checked,
	disabled,
	hint,
	id,
	label,
	onChange,
}: {
	checked: boolean;
	disabled?: boolean;
	hint?: string;
	id: string;
	label: string;
	onChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex min-h-10 items-center gap-3">
			<Switch
				aria-describedby={hint ? `${id}-hint` : undefined}
				checked={checked}
				disabled={disabled}
				id={id}
				onCheckedChange={onChange}
			/>
			<div className="min-w-0">
				<Label htmlFor={id}>{label}</Label>
				{hint ? (
					<p className="text-muted-foreground text-xs" id={`${id}-hint`}>
						{hint}
					</p>
				) : null}
			</div>
		</div>
	);
}

/** What the switch of the date says when it is off. */
const datedHint = (row: StaffUpdateRow | undefined): string =>
	row?.state === "live"
		? "Off: it keeps the date it has."
		: "Off: it goes out when you save it.";

function UpdateForm({
	editor,
	onDone,
}: {
	editor: UpdateEditor;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const form = useFormErrors();
	const stored = editor.mode === "edit" ? editor.row : undefined;
	const [values, setValues] = useState<UpdateFormValues>(() =>
		stored ? updateFromRow(stored) : blankUpdate()
	);
	// The end in game follows the date until staff set it themselves.
	const [endSet, setEndSet] = useState(Boolean(stored?.gameUntil));
	// Escape or a click next to the dialog closes it: the text is still there
	// when it opens again. An edit keeps it for the version it started from.
	const { data: me } = useMe();
	const clearDraft = useKeptDraft(
		draftKey(
			"staff-update",
			me?.user.id,
			stored ? `${stored.id}:${stored.version}` : "new"
		),
		{ ...values, endSet },
		({ endSet: wasSet, ...kept }) => {
			setEndSet(wasSet);
			setValues(kept);
		}
	);

	const set =
		(key: "body" | "cover" | "link" | "summary" | "title") =>
		(value: string) => {
			form.clear(UPDATE_FIELD[key]);
			setValues((v) => ({ ...v, [key]: value }));
		};
	const flip = (key: SwitchKey) => (checked: boolean) => {
		form.clear(UPDATE_FIELD.site);
		form.clear(UPDATE_FIELD.gameUntil);
		setValues((v) => ({ ...v, [key]: checked }));
	};

	const save = useMutation({
		mutationFn: () => {
			const input = updateInput(values, stored);
			if (!input) {
				throw new Error("Enter the dates.");
			}
			return stored
				? api.put<StaffUpdateRow>(`/api/updates/admin/${stored.id}`, input)
				: api.post<StaffUpdateRow>("/api/updates/admin", input);
		},
		onError: (error) => {
			toast.error(
				error instanceof ApiError || error instanceof Error
					? error.message
					: "Could not save the update"
			);
			// Somebody else may have changed it: the list then shows theirs.
			queryClient.invalidateQueries({ queryKey: STAFF_UPDATES_KEY });
		},
		onSuccess: (saved) => {
			toast.success(stored ? "Update saved" : "Update created");
			// Opened again before the list is back, it has the new version.
			changeLists<StaffUpdateRow>(
				queryClient,
				STAFF_UPDATES_KEY,
				({ id }) => id === saved.id,
				() => saved
			);
			queryClient.invalidateQueries({ queryKey: STAFF_UPDATES_KEY });
			clearDraft();
			onDone();
		},
	});

	const now = () => toViewerInput(new Date(), values.zone);
	const start = () => (values.dated ? values.date : now());
	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(),
				() => updateFormErrors(values)
			)}
		>
			<DialogHeader>
				<DialogTitle>{stored ? "Edit update" : "New update"}</DialogTitle>
				<DialogDescription>
					Write it once. The switches decide where players see it.
				</DialogDescription>
			</DialogHeader>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor={UPDATE_FIELD.title}>Title</FieldLabel>
					<Input
						id={UPDATE_FIELD.title}
						maxLength={STAFF_UPDATE_TITLE_MAX}
						onChange={(e) => set("title")(e.target.value)}
						placeholder="Double XP weekend"
						required
						value={values.title}
						{...form.invalid(UPDATE_FIELD.title)}
					/>
					{form.error(UPDATE_FIELD.title)}
				</Field>
				<Field>
					<FieldLabel htmlFor={UPDATE_FIELD.summary}>
						Summary, one line
					</FieldLabel>
					<Input
						id={UPDATE_FIELD.summary}
						maxLength={UPDATE_SUMMARY_MAX}
						onChange={(e) => set("summary")(e.target.value)}
						placeholder="Earn double XP on every server until Sunday."
						required
						value={values.summary}
						{...form.invalid(UPDATE_FIELD.summary)}
					/>
					<FieldDescription className="flex justify-between gap-3">
						<span>The game shows the title and this line.</span>
						<span className="shrink-0 tabular-nums">
							{values.summary.length}/{UPDATE_SUMMARY_MAX}
						</span>
					</FieldDescription>
					{form.error(UPDATE_FIELD.summary)}
				</Field>
				<div>
					<p className="font-medium text-sm">Label</p>
					<FilterChips
						label="Label"
						onChange={(type) => setValues((v) => ({ ...v, type }))}
						options={TYPE_OPTIONS}
						value={values.type}
					/>
				</div>
				<Field>
					<FieldLabel htmlFor={UPDATE_FIELD.body}>
						Full text (optional)
					</FieldLabel>
					<MarkdownEditor
						id={UPDATE_FIELD.body}
						maxLength={STAFF_UPDATE_BODY_MAX}
						onChange={set("body")}
						placeholder="More about it, for the page on the site."
						rows={6}
						value={values.body}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={UPDATE_FIELD.cover}>
						Picture (optional)
					</FieldLabel>
					<PictureField
						id={UPDATE_FIELD.cover}
						maxLength={STAFF_UPDATE_LINK_MAX}
						onChange={set("cover")}
						type="text"
						value={values.cover}
						{...form.invalid(UPDATE_FIELD.cover)}
					/>
					{form.error(UPDATE_FIELD.cover)}
				</Field>
				<Field>
					<FieldLabel htmlFor={UPDATE_FIELD.link}>Link (optional)</FieldLabel>
					<Input
						id={UPDATE_FIELD.link}
						inputMode="url"
						maxLength={STAFF_UPDATE_LINK_MAX}
						onChange={(e) => set("link")(e.target.value)}
						placeholder="https://titan.tf/…"
						value={values.link}
						{...form.invalid(UPDATE_FIELD.link)}
					/>
					{form.error(UPDATE_FIELD.link)}
				</Field>
				<fieldset className="space-y-1">
					<legend className="mb-1 font-medium text-sm">Show it</legend>
					<SwitchRow
						checked={values.site}
						id={UPDATE_FIELD.site}
						label="On the site"
						onChange={flip("site")}
					/>
					<SwitchRow
						checked={values.launcher}
						id={UPDATE_FIELD.launcher}
						label="In the launcher"
						onChange={flip("launcher")}
					/>
					<SwitchRow
						checked={values.discord}
						disabled={Boolean(stored?.discordAt)}
						hint={
							stored?.discordAt
								? "It was posted already."
								: "Posted once, when it goes out."
						}
						id={UPDATE_FIELD.discord}
						label="On Discord"
						onChange={flip("discord")}
					/>
					<SwitchRow
						checked={values.email}
						disabled={Boolean(stored?.emailAt)}
						hint={
							stored?.emailAt
								? "It was sent already."
								: "Sent once, when it goes out, to players who turned on news email. It can't be taken back."
						}
						id={UPDATE_FIELD.email}
						label="By email"
						onChange={flip("email")}
					/>
					<SwitchRow
						checked={values.game}
						hint="In !news on every server, with one line in the chat."
						id={UPDATE_FIELD.game}
						label="In game"
						onChange={flip("game")}
					/>
					{form.error(UPDATE_FIELD.site)}
				</fieldset>
				{values.game ? (
					<ZonedDateTimeField
						error={form.error(UPDATE_FIELD.gameUntil)}
						id={UPDATE_FIELD.gameUntil}
						invalid={form.invalid(UPDATE_FIELD.gameUntil)}
						label="In game until"
						onChange={(gameUntil) => {
							form.clear(UPDATE_FIELD.gameUntil);
							setEndSet(true);
							setValues((v) => ({ ...v, gameUntil }));
						}}
						quick={[
							{
								hint: "Show it in game for one day",
								label: "1 day",
								value: () => shiftInput(start(), DAY_MS),
							},
							{
								hint: "Show it in game for one week",
								label: "1 week",
								value: () => shiftInput(start(), WEEK_MS),
							},
							{
								hint: "Show it in game for four weeks",
								label: "4 weeks",
								value: () => shiftInput(start(), 4 * WEEK_MS),
							},
						]}
						value={values.gameUntil}
						zone={values.zone}
					/>
				) : null}
				<SwitchRow
					checked={values.dated}
					hint={datedHint(stored)}
					id={UPDATE_FIELD.dated}
					label="Set the date"
					onChange={flip("dated")}
				/>
				{values.dated ? (
					<ZonedDateTimeField
						error={form.error(UPDATE_FIELD.date)}
						id={UPDATE_FIELD.date}
						invalid={form.invalid(UPDATE_FIELD.date)}
						label="Goes out"
						onChange={(date) => {
							form.clear(UPDATE_FIELD.date);
							// "Later than it goes out" may no longer be wrong.
							form.clear(UPDATE_FIELD.gameUntil);
							setValues((v) => moveDate(v, date, !endSet));
						}}
						quick={[
							{
								hint: "One day from now",
								label: "+1 day",
								value: () => shiftInput(now(), DAY_MS),
							},
							{
								hint: "One week from now",
								label: "+1 week",
								value: () => shiftInput(now(), WEEK_MS),
							},
						]}
						value={values.date}
						zone={values.zone}
					/>
				) : null}
				<SwitchRow
					checked={values.hidden}
					hint="Keep it as a draft. Nobody sees it."
					id={UPDATE_FIELD.hidden}
					label="Hidden"
					onChange={flip("hidden")}
				/>
			</FieldGroup>
			<DialogFooter>
				<Button
					onClick={() => {
						clearDraft();
						onDone();
					}}
					type="button"
					variant="secondary"
				>
					Cancel
				</Button>
				<Button busy={save.isPending} type="submit">
					{save.isPending ? "Saving" : "Save"}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Write or edit one update. `editor` null = closed. */
export function UpdateDialog({
	editor,
	onClose,
}: {
	editor: UpdateEditor | null;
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
				{editor ? (
					<UpdateForm
						editor={editor}
						key={editor.mode === "edit" ? editor.row.id : "new"}
						onDone={onClose}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
