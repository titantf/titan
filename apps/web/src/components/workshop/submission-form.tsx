"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	designerKindForItemType,
	isSoundKind,
	isTextKind,
} from "@hype/contracts/workshop-designer";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GemIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorMessage, TagsInput } from "./client";
import {
	DEFAULT_PLACEMENT_DRAFT,
	destinationsQuery,
	type PlacementDraft,
} from "./destination-picker";
import { ItemPreviewCard } from "./item-preview";
import { FormSection } from "./shared";
import {
	Choice,
	Field,
	MultiCheck,
	RowsEditor,
	type SectionProps,
	TextField,
} from "./submission-fields";
import {
	initialState,
	priceCents,
	type SetField,
	toBody,
} from "./submission-form-state";
import { MissionNote, MissionPicker, TypeField } from "./submission-mission";
import { PlacementSection, placementBody } from "./submission-placement";
import { WeaponSections } from "./submission-weapon";
import { RARITIES, type WorkshopDetail, type WorkshopFilters } from "./types";

const GEMS_REQUIRED = 10;

/* -------------------------------- sections -------------------------------- */

function DetailsSections({
	form,
	set,
	edited,
	designed,
}: SectionProps & { designed: boolean; edited: boolean }) {
	return (
		<>
			<FormSection step={1} title="Workshop Details">
				<TypeField designed={designed} edited={edited} form={form} set={set} />
				<Field htmlFor="ws-title" label="Title *">
					<TextField
						id="ws-title"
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
						onChange={(v) => set("description", v)}
						value={form.description}
					/>
				</Field>
			</FormSection>
			<FormSection step={2} title="Additional Details">
				<Field label="Tags">
					<TagsInput onChange={(v) => set("tags", v)} value={form.tags} />
				</Field>
				{form.type === "Mission" ? null : (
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
						{ key: "title", placeholder: "Title" },
						{ key: "description", placeholder: "Description" },
						{ key: "url", picture: true, placeholder: "Image" },
					]}
					gridClass="sm:grid-cols-[1fr_1.5fr_1.5fr_auto]"
					onChange={(v) => set("screenshots", v)}
					rows={form.screenshots}
				/>
			</FormSection>
		</>
	);
}

/**
 * Name tags, dyes, chat lines and sounds are made in the Item Designer
 * (/workshop/designer): this form links there, and says so when editing one.
 */
function DesignerSection({
	designed,
	itemType,
}: {
	designed: boolean;
	itemType: string;
}) {
	const kind = designerKindForItemType(itemType);
	if (designed) {
		return (
			<FormSection step={5} title="Item Designer">
				<p className="text-sm">
					This item was made in the Item Designer. Its design (text, colours,
					sound) stays as it is: this form changes everything around it.
				</p>
			</FormSection>
		);
	}
	if (!kind) {
		return null;
	}
	return (
		<FormSection step={5} title="Item Designer">
			<p className="text-sm">
				A {kind.label} is made in the Item Designer, with a live preview
				{isSoundKind(kind) ? " and the song cut to length for you" : ""}.
				{isTextKind(kind) ? " It cannot be submitted from this form." : ""}
			</p>
			<Link
				className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
				href="/workshop/designer"
			>
				Open the Item Designer
			</Link>
		</FormSection>
	);
}

function ItemSections({
	form,
	set,
	itemTypes,
	designed,
	placed,
}: SectionProps & {
	designed: boolean;
	itemTypes: string[];
	/** A new item: its price is set under Where it goes (#1352). */
	placed: boolean;
}) {
	return (
		<>
			<FormSection step={4} title="Item Details">
				<div className="grid gap-4 md:grid-cols-[1fr_auto]">
					<div className="grid gap-3">
						<div className="grid grid-cols-2 gap-3">
							<Field htmlFor="ws-itype" label="Item Type">
								<Choice
									disabled={designed}
									id="ws-itype"
									label={itemTypeName}
									onChange={(v) => set("itemType", v)}
									options={itemTypes}
									placeholder="Select…"
									value={form.itemType}
								/>
							</Field>
							<Field htmlFor="ws-irarity" label="Rarity">
								<Choice
									id="ws-irarity"
									onChange={(v) => set("itemRarity", v)}
									options={RARITIES}
									value={form.itemRarity}
								/>
							</Field>
						</div>
						<Field htmlFor="ws-iname" label="Name">
							<TextField
								id="ws-iname"
								onChange={(v) => set("itemName", v)}
								value={form.itemName}
							/>
						</Field>
						{placed ? null : (
							<Field htmlFor="ws-iprice" label="Suggested Price ($)">
								<Input
									id="ws-iprice"
									max="999999999.99"
									min="0"
									onChange={(e) => set("itemPrice", e.target.value)}
									step="0.01"
									type="number"
									value={form.itemPrice}
								/>
							</Field>
						)}
						<Field htmlFor="ws-iimage" label="Image">
							<PictureField
								id="ws-iimage"
								onChange={(v) => set("itemImage", v)}
								preview={false}
								value={form.itemImage}
							/>
						</Field>
						<Field htmlFor="ws-idesc" label="Description">
							<TextField
								id="ws-idesc"
								onChange={(v) => set("itemDescription", v)}
								value={form.itemDescription}
							/>
						</Field>
					</div>
					<ItemPreviewCard
						caption={itemTypeName(form.itemType)}
						description={form.itemDescription}
						image={form.itemImage}
						name={form.itemName}
						price={placed ? undefined : priceCents(form.itemPrice)}
						rarity={form.itemRarity}
					/>
				</div>
			</FormSection>
			<DesignerSection designed={designed} itemType={form.itemType} />
		</>
	);
}

const names = (rows: { name: string }[] | undefined) =>
	(rows ?? []).map((r) => r.name);

function TypeSections({
	form,
	set,
	filters,
	designed,
	missionSlug,
	placed,
}: SectionProps & {
	designed: boolean;
	filters: WorkshopFilters | undefined;
	missionSlug: string | null;
	placed: boolean;
}) {
	switch (form.type) {
		case "Weapon":
			return <WeaponSections form={form} set={set} />;
		case "Item":
			return (
				<ItemSections
					designed={designed}
					form={form}
					itemTypes={names(filters?.item)}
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

function FilesSection({ form, set }: SectionProps) {
	return (
		<FormSection title="Files">
			<Field htmlFor="ws-source" label="Source (original URL)">
				<TextField
					id="ws-source"
					onChange={(v) => set("source", v)}
					type="url"
					value={form.source}
				/>
			</Field>
			{form.type === "Map" ? null : (
				<Field hint="e.g. an .mp3 or .vpk" htmlFor="ws-file" label="File URL">
					<TextField
						id="ws-file"
						onChange={(v) => set("file", v)}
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
					onChange={(v) => set("changeTitle", v)}
					required
					value={form.changeTitle}
				/>
			</Field>
			<Field htmlFor="ws-cdesc" label="What changed?">
				<TextField
					id="ws-cdesc"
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
	const destinations = useQuery(destinationsQuery).data?.destinations;
	const placed = !editId && form.type === "Item";

	const errors = useFormErrors();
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
						...(placed ? placementBody(placement, destinations) : {}),
					}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (data) => {
			toast.success(editId ? "Submission updated." : "Submission created.");
			router.push(`/workshop/${data.id}`);
			router.refresh();
		},
	});

	if (isLoading) {
		return <Skeleton className="h-96 w-full" />;
	}
	const gems = me?.balances.gems ?? 0;
	if (!editId && gems < GEMS_REQUIRED) {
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
		<form noValidate onSubmit={errors.onSubmit(() => save.mutate())}>
			<DetailsSections
				designed={designed}
				edited={Boolean(editId)}
				form={form}
				set={set}
			/>
			<TypeSections
				designed={designed}
				filters={filters.data}
				form={form}
				missionSlug={initial?.mission?.slug ?? null}
				placed={placed}
				set={set}
			/>
			{placed ? (
				<PlacementSection onChange={setPlacement} value={placement} />
			) : null}
			{form.type === "Mission" ? null : <FilesSection form={form} set={set} />}
			{editId ? <ChangelogSection form={form} set={set} /> : null}
			<div className="flex flex-col items-end gap-2 pt-4">
				{errors.summary()}
				<Button disabled={save.isPending} type="submit">
					{editId ? (
						"Save changes"
					) : (
						<>
							Submit <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" /> /{" "}
							<CurrencyAmount amount={gems} currency="gems" />
						</>
					)}
				</Button>
			</div>
		</form>
	);
}
