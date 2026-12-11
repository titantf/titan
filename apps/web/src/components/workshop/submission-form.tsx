"use client";

import {
	designerKindForItemType,
	isSoundKind,
	isTextKind,
} from "@hype/contracts/workshop-designer";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { GemIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { errorMessage, MarkdownEditor, TagsInput } from "./client";
import { ItemPreviewCard } from "./item-preview";
import { FormSection } from "./shared";
import type { FormState, SetField } from "./submission-form-state";
import { initialState, priceCents, toBody } from "./submission-form-state";
import type { WorkshopDetail, WorkshopFilters, WorkshopType } from "./types";
import { RARITIES, TF2_CLASSES, WEAPON_SLOTS, WORKSHOP_TYPES } from "./types";

const GEMS_REQUIRED = 10;

/* ------------------------------- primitives ------------------------------- */

function Field({
	label,
	htmlFor,
	children,
	hint,
}: {
	label: string;
	htmlFor?: string;
	children: ReactNode;
	hint?: string;
}) {
	return (
		<div className="grid gap-2">
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
		</div>
	);
}

function TextField({
	id,
	value,
	onChange,
	type = "text",
	required,
}: {
	id: string;
	value: string;
	onChange: (v: string) => void;
	type?: "text" | "url";
	required?: boolean;
}) {
	return (
		<Input
			id={id}
			onChange={(e) => onChange(e.target.value)}
			placeholder={type === "url" ? "https://…" : undefined}
			required={required}
			type={type}
			value={value}
		/>
	);
}

function Choice({
	id,
	value,
	options,
	onChange,
	placeholder,
	disabled,
}: {
	id: string;
	value: string;
	options: readonly string[];
	onChange: (v: string) => void;
	placeholder?: string;
	disabled?: boolean;
}) {
	return (
		<NativeSelect
			disabled={disabled}
			id={id}
			onChange={(e) => onChange(e.target.value)}
			value={value}
		>
			{placeholder ? <option value="">{placeholder}</option> : null}
			{options.map((o) => (
				<option key={o}>{o}</option>
			))}
		</NativeSelect>
	);
}

function MultiCheck({
	options,
	value,
	onChange,
	empty,
}: {
	options: readonly string[];
	value: string[];
	onChange: (v: string[]) => void;
	empty?: string;
}) {
	if (options.length === 0) {
		return <p className="text-muted-foreground text-xs">{empty}</p>;
	}
	return (
		<div className="flex flex-wrap gap-x-4 gap-y-2">
			{options.map((o) => (
				<Label className="flex items-center gap-2 font-normal" key={o}>
					<Checkbox
						checked={value.includes(o)}
						onCheckedChange={(c) =>
							onChange(c ? [...value, o] : value.filter((x) => x !== o))
						}
					/>
					{o}
				</Label>
			))}
		</div>
	);
}

/** Repeater of rows with text inputs (screenshots, weapon stats). */
function RowsEditor<T extends Record<string, string>>({
	rows,
	onChange,
	columns,
	blank,
	addLabel,
	gridClass,
}: {
	rows: T[];
	onChange: (rows: T[]) => void;
	columns: { key: keyof T & string; placeholder: string; type?: "url" }[];
	blank: T;
	addLabel: string;
	gridClass: string;
}) {
	const update = (index: number, key: keyof T, value: string) =>
		onChange(rows.map((r, j) => (j === index ? { ...r, [key]: value } : r)));
	return (
		<>
			{rows.map((row, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: positional rows without identity
				<div className={`grid gap-2 ${gridClass}`} key={i}>
					{columns.map((col) => (
						<Input
							aria-label={`${col.placeholder} (row ${i + 1})`}
							key={col.key}
							onChange={(e) => update(i, col.key, e.target.value)}
							placeholder={col.placeholder}
							required={col.type === "url"}
							type={col.type ?? "text"}
							value={row[col.key]}
						/>
					))}
					<Button
						aria-label="Remove row"
						onClick={() => onChange(rows.filter((_, j) => j !== i))}
						size="icon"
						type="button"
						variant="ghost"
					>
						×
					</Button>
				</div>
			))}
			<Button
				className="w-fit"
				onClick={() => onChange([...rows, { ...blank }])}
				size="sm"
				type="button"
				variant="outline"
			>
				{addLabel}
			</Button>
		</>
	);
}

/* -------------------------------- sections -------------------------------- */

interface SectionProps {
	form: FormState;
	set: SetField;
}

function DetailsSections({
	form,
	set,
	designed,
}: SectionProps & { designed: boolean }) {
	return (
		<>
			<FormSection step={1} title="Workshop Details">
				<Field htmlFor="ws-type" label="Submission Type">
					<Choice
						disabled={designed}
						id="ws-type"
						onChange={(v) => set("type", v as WorkshopType)}
						options={WORKSHOP_TYPES}
						value={form.type}
					/>
				</Field>
				<Field htmlFor="ws-title" label="Title *">
					<TextField
						id="ws-title"
						onChange={(v) => set("title", v)}
						required
						value={form.title}
					/>
				</Field>
				<Field hint="Ideally 200×200." htmlFor="ws-thumb" label="Thumbnail URL">
					<TextField
						id="ws-thumb"
						onChange={(v) => set("thumbnail", v)}
						type="url"
						value={form.thumbnail}
					/>
				</Field>
				<Field label="Description">
					<MarkdownEditor
						onChange={(v) => set("description", v)}
						value={form.description}
					/>
				</Field>
			</FormSection>
			<FormSection step={2} title="Additional Details">
				<Field label="Tags">
					<TagsInput onChange={(v) => set("tags", v)} value={form.tags} />
				</Field>
				<div className="flex items-start justify-between gap-4 rounded-lg border p-3">
					<div className="space-y-0.5">
						<Label htmlFor="ws-creator">I am the creator</Label>
						<p className="text-muted-foreground text-xs">
							Turn off if you are reuploading or suggesting someone else's work.
						</p>
					</div>
					<Switch
						checked={form.creator}
						id="ws-creator"
						onCheckedChange={(v) => set("creator", v)}
					/>
				</div>
			</FormSection>
			<FormSection step={3} title="Screenshots">
				<RowsEditor
					addLabel="Add screenshot"
					blank={{ description: "", title: "", url: "" }}
					columns={[
						{ key: "title", placeholder: "Title" },
						{ key: "description", placeholder: "Description" },
						{ key: "url", placeholder: "Image URL", type: "url" },
					]}
					gridClass="sm:grid-cols-[1fr_1.5fr_1.5fr_auto]"
					onChange={(v) => set("screenshots", v)}
					rows={form.screenshots}
				/>
			</FormSection>
		</>
	);
}

function WeaponSections({ form, set }: SectionProps) {
	const caption = [form.weaponSlot, form.weaponClass.join(", ")]
		.filter(Boolean)
		.join(" · ");
	return (
		<>
			<FormSection step={4} title="Weapon Details">
				<div className="grid gap-4 md:grid-cols-[1fr_auto]">
					<div className="grid gap-3">
						<div className="grid grid-cols-2 gap-3">
							<Field htmlFor="ws-slot" label="Slot">
								<Choice
									id="ws-slot"
									onChange={(v) => set("weaponSlot", v)}
									options={WEAPON_SLOTS}
									value={form.weaponSlot}
								/>
							</Field>
							<Field htmlFor="ws-wrarity" label="Rarity">
								<Choice
									id="ws-wrarity"
									onChange={(v) => set("weaponRarity", v)}
									options={RARITIES}
									value={form.weaponRarity}
								/>
							</Field>
						</div>
						<Field label="Classes">
							<MultiCheck
								onChange={(v) => set("weaponClass", v)}
								options={TF2_CLASSES}
								value={form.weaponClass}
							/>
						</Field>
						<Field htmlFor="ws-wname" label="Name">
							<TextField
								id="ws-wname"
								onChange={(v) => set("weaponName", v)}
								value={form.weaponName}
							/>
						</Field>
						<Field htmlFor="ws-wimage" label="Image URL">
							<TextField
								id="ws-wimage"
								onChange={(v) => set("weaponImage", v)}
								type="url"
								value={form.weaponImage}
							/>
						</Field>
						<Field htmlFor="ws-wdesc" label="Description">
							<TextField
								id="ws-wdesc"
								onChange={(v) => set("weaponDescription", v)}
								value={form.weaponDescription}
							/>
						</Field>
					</div>
					<ItemPreviewCard
						caption={caption}
						description={form.weaponDescription}
						image={form.weaponImage}
						name={form.weaponName}
						rarity={form.weaponRarity}
					/>
				</div>
			</FormSection>
			<FormSection
				description="e.g. type 'Color: blue' with '+50% Damage'."
				step={5}
				title="Weapon Stats"
			>
				<RowsEditor
					addLabel="Add stat"
					blank={{ description: "", type: "" }}
					columns={[
						{ key: "type", placeholder: "Color: red|blue" },
						{ key: "description", placeholder: "+50% Damage" },
					]}
					gridClass="sm:grid-cols-[1fr_2fr_auto]"
					onChange={(v) => set("stats", v)}
					rows={form.stats}
				/>
			</FormSection>
		</>
	);
}

/**
 * Name tags, dyes, chat lines and sounds are made in the Item Designer
 * (/workshop/designer): this form links there, and says so when the
 * submission being edited came from it.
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
}: SectionProps & { designed: boolean; itemTypes: string[] }) {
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
						<Field htmlFor="ws-iimage" label="Image URL">
							<TextField
								id="ws-iimage"
								onChange={(v) => set("itemImage", v)}
								type="url"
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
						caption={form.itemType}
						description={form.itemDescription}
						image={form.itemImage}
						name={form.itemName}
						price={priceCents(form.itemPrice)}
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
}: SectionProps & {
	designed: boolean;
	filters: WorkshopFilters | undefined;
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
			return (
				<FormSection step={4} title="Mission Details">
					<Field label="Mission Types">
						<MultiCheck
							empty="No mission types configured."
							onChange={(v) => set("missionTypes", v)}
							options={names(filters?.mission)}
							value={form.missionTypes}
						/>
					</Field>
				</FormSection>
			);
		default:
			return null;
	}
}

function FilesSection({ form, set }: SectionProps) {
	const isMap = form.type === "Map" || form.type === "Mission";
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
			{isMap ? null : (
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
				: api.post<{ id: string }>("/api/workshop/submissions", toBody(form)),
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
						You need {GEMS_REQUIRED} gems to submit a workshop item.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<form noValidate onSubmit={errors.onSubmit(() => save.mutate())}>
			<DetailsSections designed={designed} form={form} set={set} />
			<TypeSections
				designed={designed}
				filters={filters.data}
				form={form}
				set={set}
			/>
			<FilesSection form={form} set={set} />
			{editId ? <ChangelogSection form={form} set={set} /> : null}
			<div className="flex flex-col items-end gap-2 pt-4">
				{errors.summary()}
				<Button disabled={save.isPending} type="submit">
					{editId
						? "Save changes"
						: `Submit (${formatNumber(GEMS_REQUIRED)} / ${formatNumber(gems)} gems)`}
				</Button>
			</div>
		</form>
	);
}
