"use client";

// The fields of "Submit to Workshop" for a mission, in one column so they fit
// a dialog and a phone. Pictures, tags and text boxes are the Workshop form's.
import { MISSION_ENTRY_LIMITS } from "@hype/contracts/mission-submissions";
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
} from "@hype/contracts/staff-map-pools";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { SendIcon } from "lucide-react";
import { useId } from "react";

import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { TagsInput } from "@/components/workshop/client";
import { Field, RowsEditor } from "@/components/workshop/submission-fields";
import { useFormErrors } from "@/hooks/use-form-errors";

import { type SubmitValues, submitProblems } from "./mission-submit-state";

const TIER_OPTIONS = MISSION_TIERS.map((tier) => ({
	label: MISSION_TIER_LABELS[tier],
	value: tier,
}));

const FIELDS = [
	"title",
	"description",
	"thumbnail",
	"pictures",
	"tier",
	"tags",
	"copy",
	"note",
] as const;

export function MissionSubmitFields({
	onChange,
	onSubmit,
	sending,
	update,
	values,
}: {
	onChange: (values: SubmitValues) => void;
	onSubmit: () => void;
	sending: boolean;
	/** The mission has an entry: this sends in a new version of it. */
	update: boolean;
	values: SubmitValues;
}) {
	const base = useId();
	const errors = useFormErrors();
	const ids = Object.fromEntries(
		FIELDS.map((name) => [name, `${base}-${name}`])
	) as Record<(typeof FIELDS)[number], string>;
	const set = (changes: Partial<SubmitValues>, field: string) => {
		onChange({ ...values, ...changes });
		errors.clear(field);
	};
	const problems = () => {
		const found = submitProblems(values);
		return {
			[ids.description]: found.description,
			[ids.pictures]: found.pictures,
			[ids.tags]: found.tags,
			[ids.thumbnail]: found.thumbnail,
			[ids.tier]: found.tier,
			[ids.title]: found.title,
		};
	};
	const described = errors.invalid(ids.description);

	return (
		<form
			className="grid gap-5"
			noValidate
			onSubmit={errors.onSubmit(onSubmit, problems)}
		>
			<Field htmlFor={ids.title} label="Title">
				<Input
					id={ids.title}
					maxLength={MISSION_ENTRY_LIMITS.title}
					onChange={(e) => set({ title: e.target.value }, ids.title)}
					required
					value={values.title}
					{...errors.invalid(ids.title)}
				/>
				{errors.error(ids.title)}
			</Field>
			<Field label="Description">
				<MarkdownEditor
					aria-label="Description"
					describedBy={described["aria-describedby"]}
					id={ids.description}
					invalid={described["aria-invalid"]}
					onChange={(description) => set({ description }, ids.description)}
					value={values.description}
				/>
				{errors.error(ids.description)}
			</Field>
			<Field
				hint="The picture on its Workshop card."
				htmlFor={ids.thumbnail}
				label="Thumbnail"
			>
				<PictureField
					id={ids.thumbnail}
					onChange={(thumbnail) => set({ thumbnail }, ids.thumbnail)}
					value={values.thumbnail}
					{...errors.invalid(ids.thumbnail)}
				/>
				{errors.error(ids.thumbnail)}
			</Field>
			<fieldset className="grid min-w-0 gap-2">
				<legend className="mb-2 font-medium text-sm">Pictures</legend>
				<RowsEditor
					addLabel="Add picture"
					blank={{ description: "", title: "", url: "" }}
					columns={[
						{ key: "title", placeholder: "Title" },
						{ key: "description", placeholder: "Description" },
						{ key: "url", picture: true, placeholder: "Image" },
					]}
					gridClass="sm:grid-cols-[1fr_1.5fr_1.5fr_auto]"
					onChange={(screenshots) => set({ screenshots }, ids.pictures)}
					rows={values.screenshots}
				/>
				{errors.error(ids.pictures)}
			</fieldset>
			<Field
				hint="Your guess. Staff can change it when they accept the mission."
				htmlFor={ids.tier}
				label="Difficulty"
			>
				<OptionSelect
					id={ids.tier}
					onValueChange={(tier) => set({ tier }, ids.tier)}
					options={TIER_OPTIONS}
					placeholder="Pick a difficulty"
					value={values.tier}
					{...errors.invalid(ids.tier)}
				/>
				{errors.error(ids.tier)}
			</Field>
			<Field htmlFor={ids.tags} label="Tags">
				<TagsInput
					id={ids.tags}
					onChange={(tags) => set({ tags }, ids.tags)}
					value={values.tags}
				/>
				{errors.error(ids.tags)}
			</Field>
			<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3">
				<div className="space-y-0.5">
					<Label htmlFor={ids.copy}>Players may open a copy</Label>
					<p className="text-muted-foreground text-xs">
						They can open it in the Mission Maker and change their own copy.
						Yours stays as it is.
					</p>
				</div>
				<Switch
					checked={values.allowCopy}
					id={ids.copy}
					onCheckedChange={(allowCopy) => set({ allowCopy }, ids.copy)}
				/>
			</div>
			{update ? (
				<Field
					hint="Shown in the changelog on the Workshop page."
					htmlFor={ids.note}
					label="What is new (optional)"
				>
					<Textarea
						id={ids.note}
						maxLength={MISSION_ENTRY_LIMITS.note}
						onChange={(e) => set({ note: e.target.value }, ids.note)}
						rows={3}
						value={values.note}
					/>
				</Field>
			) : null}
			<Button className="sm:ml-auto sm:w-fit" disabled={sending} type="submit">
				{sending ? <Spinner /> : <SendIcon aria-hidden />}
				{update ? "Send new version" : "Submit to Workshop"}
			</Button>
		</form>
	);
}
