"use client";

import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";

import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";

import { TagsInput } from "./client";
import { FormSection } from "./shared";
import { StudioButton } from "./studio/studio-button";
import {
	Field,
	RowsEditor,
	type SectionProps,
	TextField,
} from "./submission-fields";
import { SUBMISSION_LIMITS } from "./submission-form-state";
import { TypeField } from "./submission-mission";

export const DESCRIPTION_ID = "ws-desc";

/** What every submission has: its details, tags and screenshots. */
export function DetailsSections({
	form,
	set,
	edited,
	designed,
	pageOnly,
}: SectionProps & { designed: boolean; edited: boolean; pageOnly: boolean }) {
	// A row nobody filled in makes way for a clip.
	const shots = form.screenshots.filter((row) =>
		Object.values(row).some((value) => value.trim())
	);
	return (
		<>
			<FormSection step={1} title="Workshop details">
				<TypeField designed={designed} edited={edited} form={form} set={set} />
				<Field htmlFor="ws-title" label="Title *">
					<TextField
						id="ws-title"
						maxLength={SUBMISSION_LIMITS.title}
						onChange={(v) => set("title", v)}
						required
						value={form.title}
					/>
				</Field>
				<Field hint="Ideally 200×200." htmlFor="ws-thumb" label="Thumbnail">
					<PictureField
						id="ws-thumb"
						onChange={(v) => set("thumbnail", v)}
						value={form.thumbnail}
					/>
				</Field>
				<Field label="Description">
					<MarkdownEditor
						aria-label="Description"
						id={DESCRIPTION_ID}
						maxLength={SUBMISSION_LIMITS.description}
						onChange={(v) => set("description", v)}
						value={form.description}
					/>
				</Field>
			</FormSection>
			<FormSection step={2} title="Additional details">
				<Field label="Tags">
					<TagsInput onChange={(v) => set("tags", v)} value={form.tags} />
				</Field>
				{pageOnly ? null : (
					<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3">
						<div className="space-y-0.5">
							<Label htmlFor="ws-creator">I am the creator</Label>
							<p className="text-muted-foreground text-xs">
								Turn off if you are reuploading or suggesting someone else's
								work.
							</p>
						</div>
						<Switch
							checked={form.creator}
							id="ws-creator"
							onCheckedChange={(v) => set("creator", v)}
						/>
					</div>
				)}
			</FormSection>
			<FormSection step={3} title="Screenshots">
				<RowsEditor
					addLabel="Add screenshot"
					blank={{ description: "", title: "", url: "" }}
					columns={[
						{
							key: "title",
							maxLength: SUBMISSION_LIMITS.screenshotTitle,
							placeholder: "Title",
						},
						{
							key: "description",
							maxLength: SUBMISSION_LIMITS.screenshotDescription,
							placeholder: "Description",
						},
						{ key: "url", picture: true, placeholder: "Image" },
					]}
					gridClass="sm:grid-cols-[1fr_1.5fr_1.5fr_auto]"
					max={SUBMISSION_LIMITS.screenshots}
					onChange={(v) => set("screenshots", v)}
					rows={form.screenshots}
				/>
				{shots.length < SUBMISSION_LIMITS.screenshots ? (
					<StudioButton
						hint="Have a video of it? Cut the best seconds into a small moving picture. It has no sound."
						label="Cut a clip"
						onDone={({ image }) =>
							set("screenshots", [
								...shots,
								{ description: "", title: "", url: image },
							])
						}
						tool="clip"
					/>
				) : null}
			</FormSection>
		</>
	);
}
