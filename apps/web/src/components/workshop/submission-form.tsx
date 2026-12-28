"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GemIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { PictureField } from "@/components/core/picture-field";
import { SendError } from "@/components/core/send-error";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api, newIdempotencyKey } from "@/lib/api-client";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { toast } from "@/lib/toast";
import { youtubeIdOfLink } from "@/lib/video-embeds";
import { errorMessage, TagsInput } from "./client";
import { alreadySubmittedId } from "./designer/submit-attempt";
import {
	DEFAULT_PLACEMENT_DRAFT,
	destinationsQuery,
	type PlacementDraft,
} from "./destination-picker";
import {
	formDecisionOf,
	isMadeInDesigner,
	itemTypeOptions,
} from "./item-type-help";
import { FormSection } from "./shared";
import { StudioButton } from "./studio/studio-button";
import {
	Field,
	MultiCheck,
	RowsEditor,
	type SectionProps,
	TextField,
} from "./submission-fields";
import {
	descriptionProblem,
	initialState,
	type SetField,
	SUBMISSION_LIMITS,
	toBody,
} from "./submission-form-state";
import {
	AcceptedNote,
	MissionNote,
	MissionPicker,
	TypeField,
} from "./submission-mission";
import { PlacementSection, placementBody } from "./submission-placement";
import type { WorkshopDetail, WorkshopFilters } from "./types";

/* Only a YouTube link loads the player's box. */
const SourceVideo = dynamic(
	() => import("./studio/source-video").then((m) => m.SourceVideo),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

const SectionLoading = () => <Skeleton className="h-96 w-full" />;

// Only one kind's own fields show, and both bring the item preview card, so
// their code comes after the first load (the page's size limit, #966).
const ItemSections = dynamic(
	() => import("./submission-item").then((m) => m.ItemSections),
	{ loading: SectionLoading }
);
const WeaponSections = dynamic(
	() => import("./submission-weapon").then((m) => m.WeaponSections),
	{ loading: SectionLoading }
);

const GEMS_REQUIRED = 10;
const DESCRIPTION_ID = "ws-desc";

/* -------------------------------- sections -------------------------------- */

function DetailsSections({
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
			<FormSection step={1} title="Workshop Details">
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
			<FormSection step={2} title="Additional Details">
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

const names = (rows: { name: string }[] | undefined) =>
	(rows ?? []).map((r) => r.name);

function TypeSections({
	accepted,
	form,
	set,
	filters,
	designed,
	missionSlug,
	placed,
	storedFunction,
	storedType,
}: SectionProps & {
	accepted: boolean;
	designed: boolean;
	filters: WorkshopFilters | undefined;
	missionSlug: string | null;
	placed: boolean;
	/** The item function and type of the submission being edited. */
	storedFunction: string | undefined;
	storedType: string | undefined;
}) {
	if (accepted && form.type !== "Mission") {
		return <AcceptedNote />;
	}
	switch (form.type) {
		case "Weapon":
			return <WeaponSections form={form} set={set} />;
		case "Item":
			return (
				<ItemSections
					designed={designed}
					form={form}
					itemFunction={storedFunction}
					itemTypes={itemTypeOptions(names(filters?.item), storedType)}
					placed={placed}
					set={set}
				/>
			);
		case "Map":
			return (
				<FormSection step={4} title="Map Details">
					<Field label="Map Types">
						<MultiCheck
							empty="No map types configured."
							onChange={(v) => set("mapTypes", v)}
							options={names(filters?.map)}
							value={form.mapTypes}
						/>
					</Field>
				</FormSection>
			);
		case "Mission":
			return <MissionNote slug={missionSlug} />;
		default:
			return null;
	}
}

function FilesSection({
	form,
	set,
	placed,
}: SectionProps & { placed: boolean }) {
	const needs = form.type === "Item" ? formDecisionOf(form.itemType) : null;
	const required = placed && needs?.file?.required === true;
	return (
		<FormSection title="Files">
			<Field
				hint="Where it comes from. A YouTube link also plays on the submission page."
				htmlFor="ws-source"
				label="Source (original URL)"
			>
				<TextField
					id="ws-source"
					onChange={(v) => set("source", v)}
					type="url"
					value={form.source}
				/>
			</Field>
			{youtubeIdOfLink(form.source) ? (
				<div className="grid max-w-md gap-2">
					<SourceVideo link={form.source} />
					<p className="text-muted-foreground text-xs">
						This video shows on the submission page, as a preview and as credit.
						It is not downloaded: YouTube does not allow that. To cut a clip,
						choose your own file.
					</p>
				</div>
			) : null}
			{form.type === "Map" ? null : (
				<Field
					hint={needs?.file?.help ?? "e.g. an .mp3 or .vpk"}
					htmlFor="ws-file"
					label={required ? "File URL *" : "File URL"}
				>
					<TextField
						id="ws-file"
						onChange={(v) => set("file", v)}
						required={required}
						type="url"
						value={form.file}
					/>
				</Field>
			)}
		</FormSection>
	);
}

function ChangelogSection({ form, set }: SectionProps) {
	return (
		<FormSection
			description="Every edit is recorded in the submission's changelog."
			title="Changelog"
		>
			<Field htmlFor="ws-ctitle" label="Title *">
				<TextField
					id="ws-ctitle"
					maxLength={SUBMISSION_LIMITS.changeTitle}
					onChange={(v) => set("changeTitle", v)}
					required
					value={form.changeTitle}
				/>
			</Field>
			<Field htmlFor="ws-cdesc" label="What changed?">
				<TextField
					id="ws-cdesc"
					maxLength={SUBMISSION_LIMITS.changeDescription}
					onChange={(v) => set("changeDescription", v)}
					value={form.changeDescription}
				/>
			</Field>
		</FormSection>
	);
}

/* ---------------------------------- form ---------------------------------- */

/** /workshop/new and /workshop/[id]/edit */
export function SubmissionForm({ initial }: { initial?: WorkshopDetail }) {
	const router = useRouter();
	const { data: me, isLoading } = useMe();
	const filters = useQuery({
		queryFn: () => api.get<WorkshopFilters>("/api/workshop/filters"),
		queryKey: ["workshop", "filters"],
		staleTime: 300_000,
	});
	const [form, setForm] = useState(() => initialState(initial));
	const set: SetField = (key, value) =>
		setForm((prev) => ({ ...prev, [key]: value }));
	const editId = initial?.submission.id;
	// Made in the Item Designer: the design is not edited here.
	const designed = Boolean(initial?.design);
	// A new item's destination and price (#1352); later edits are on its page.
	const [placement, setPlacement] = useState<PlacementDraft>(
		DEFAULT_PLACEMENT_DRAFT
	);
	// One submission, also when it is sent again after a lost answer or a refresh.
	const [attemptId, setAttemptId] = useState(newIdempotencyKey);
	const [version] = useState(() => draftVersion(form));
	const clearDraft = useKeptDraft(
		draftKey(
			"workshop-draft",
			me?.user.id,
			editId ? `${editId}:${version}` : ""
		),
		{ attemptId, form, placement },
		(kept) => {
			setAttemptId(kept.attemptId);
			setForm({ ...form, ...kept.form });
			setPlacement(kept.placement);
		}
	);
	const destinations = useQuery(destinationsQuery).data?.destinations;
	const placed = !editId && form.type === "Item";
	// The form ends at the link to the Item Designer: nothing to send here.
	const elsewhere = placed && isMadeInDesigner(form.itemType);
	const accepted = initial?.submission.result === "accepted";
	const pageOnly = accepted || form.type === "Mission";

	const errors = useFormErrors();
	const queryClient = useQueryClient();
	const open = (id: string) => {
		clearDraft();
		// The page would show the copy it kept from before the edit.
		queryClient.removeQueries({ queryKey: ["workshop", "submission", id] });
		router.push(`/workshop/${id}`);
		router.refresh();
	};
	const save = useMutation({
		mutationFn: () =>
			editId
				? api.patch<{ id: string }>(`/api/workshop/submissions/${editId}`, {
						...toBody(form),
						changelog: {
							description: form.changeDescription,
							title: form.changeTitle,
						},
					})
				: api.post<{ id: string }>("/api/workshop/submissions", {
						...toBody(form),
						attemptId,
						...(placed ? placementBody(placement, destinations) : {}),
					}),
		onError: (error) => {
			const sent = editId ? null : alreadySubmittedId(error);
			if (sent) {
				toast.success("Your submission was already sent. Here it is.");
				open(sent);
				return;
			}
			toast.error(errorMessage(error));
		},
		onSuccess: (data) => {
			toast.success(editId ? "Submission updated." : "Submission created.");
			open(data.id);
		},
	});

	if (isLoading) {
		return <Skeleton className="h-96 w-full" />;
	}
	const gems = me?.balances.gems ?? 0;
	if (!editId && me && gems < GEMS_REQUIRED) {
		return (
			<Empty className="border">
				<EmptyHeader>
					<GemIcon className="mx-auto size-8 text-muted-foreground" />
					<EmptyTitle>No Gems</EmptyTitle>
					<EmptyDescription>
						You need <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" />{" "}
						to submit a workshop item.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	if (!editId && form.type === "Mission") {
		return (
			<>
				<FormSection step={1} title="Submission Type">
					<TypeField designed={false} edited={false} form={form} set={set} />
				</FormSection>
				<MissionPicker />
			</>
		);
	}

	return (
		<form
			noValidate
			onSubmit={errors.onSubmit(
				() => save.mutate(),
				() => ({ [DESCRIPTION_ID]: descriptionProblem(form.description) })
			)}
		>
			<DetailsSections
				designed={designed || pageOnly}
				edited={Boolean(editId)}
				form={form}
				pageOnly={pageOnly}
				set={set}
			/>
			<TypeSections
				accepted={accepted}
				designed={designed}
				filters={filters.data}
				form={form}
				missionSlug={initial?.mission?.slug ?? null}
				placed={placed}
				set={set}
				storedFunction={initial?.submission.itemFunction}
				storedType={initial?.submission.itemType}
			/>
			{placed && !elsewhere ? (
				<PlacementSection onChange={setPlacement} value={placement} />
			) : null}
			{pageOnly || elsewhere ? null : (
				<FilesSection form={form} placed={placed} set={set} />
			)}
			{editId ? <ChangelogSection form={form} set={set} /> : null}
			{elsewhere ? null : (
				<div className="flex flex-col items-end gap-2 pt-4">
					{errors.summary()}
					<SendError error={save.error} say={errorMessage} />
					<Button busy={save.isPending} type="submit">
						{editId ? (
							"Save changes"
						) : (
							<>
								Submit <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" />{" "}
								/ <CurrencyAmount amount={gems} currency="gems" />
							</>
						)}
					</Button>
				</div>
			)}
		</form>
	);
}
