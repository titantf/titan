"use client";

import type { MapMode } from "@hype/contracts/maps";
import type { MapAdminDetail } from "@hype/contracts/maps-admin";
import { MAP_DESCRIPTION_MAX, MAP_TITLE_MAX } from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useState } from "react";
import { RelativeTime } from "@/components/site/relative-time";
import { useFormErrors } from "@/hooks/use-form-errors";
import { toast } from "@/lib/toast";

import { MODE_LABEL } from "../mode-meta";
import { Panel } from "./admin-bits";
import { CreatorsField } from "./creators-field";
import type { DetailsDraft } from "./map-admin-logic";
import {
	draftFromDetail,
	FIELD,
	isDraftDirty,
	nextCreatorKey,
	parseWorkshopId,
	patchFromDraft,
	validateDraft,
} from "./map-admin-logic";
import type { MapAdminActions } from "./use-map-admin";

const MODES = (Object.entries(MODE_LABEL) as [MapMode, string][]).sort((a, b) =>
	a[1].localeCompare(b[1])
);

/** Staff overrides of what the map page shows: title, mode, creators, text, Workshop. */
export function MapDetailsForm({
	detail,
	save,
}: {
	detail: MapAdminDetail;
	save: MapAdminActions["save"];
}) {
	const [draft, setDraft] = useState<DetailsDraft>(() =>
		draftFromDetail(detail)
	);
	const form = useFormErrors();
	const dirty = isDraftDirty(detail, draft);
	const workshop = parseWorkshopId(draft.workshopId).value;

	const set = <K extends keyof DetailsDraft>(
		key: K,
		value: DetailsDraft[K],
		id: string
	) => {
		setDraft((d) => ({ ...d, [key]: value }));
		form.clear(id);
	};

	const submit = () => {
		const body = patchFromDraft(detail, draft);
		if (Object.keys(body).length === 0) {
			toast("Nothing changed");
			return;
		}
		save.mutate(body, { onSuccess: (next) => setDraft(draftFromDetail(next)) });
	};

	return (
		<Panel id="map-db-details" title="Details">
			<form
				aria-labelledby="map-db-details"
				className="grid gap-4 md:grid-cols-2"
				noValidate
				onSubmit={form.onSubmit(submit, () => validateDraft(draft))}
			>
				<Field>
					<FieldLabel htmlFor={FIELD.title}>Title</FieldLabel>
					<Input
						id={FIELD.title}
						maxLength={MAP_TITLE_MAX}
						onChange={(e) => set("title", e.target.value, FIELD.title)}
						placeholder={detail.autoTitle}
						value={draft.title}
						{...form.invalid(FIELD.title)}
					/>
					{form.error(FIELD.title)}
					<FieldDescription className="text-xs">
						Empty uses {detail.autoTitle}, from {detail.name}.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor={FIELD.mode}>Mode</FieldLabel>
					<NativeSelect
						id={FIELD.mode}
						onChange={(e) =>
							set("mode", e.target.value as MapMode | "", FIELD.mode)
						}
						value={draft.mode}
					>
						<option value="">
							From the map name ({MODE_LABEL[detail.autoMode]})
						</option>
						{MODES.map(([mode, label]) => (
							<option key={mode} value={mode}>
								{label}
							</option>
						))}
					</NativeSelect>
					<FieldDescription className="text-xs">
						Sets the mode chip and the filter the map shows under.
					</FieldDescription>
				</Field>
				<CreatorsField
					creators={draft.creators}
					form={form}
					onAdd={() =>
						setDraft((d) => ({
							...d,
							creators: [
								...d.creators,
								{ key: nextCreatorKey(d), name: "", steamId: "" },
							],
						}))
					}
					onChange={(key, patch) =>
						setDraft((d) => ({
							...d,
							creators: d.creators.map((c) =>
								c.key === key ? { ...c, ...patch } : c
							),
						}))
					}
					onRemove={(key) =>
						setDraft((d) => ({
							...d,
							creators: d.creators.filter((c) => c.key !== key),
						}))
					}
				/>
				<Field className="md:col-span-2">
					<FieldLabel htmlFor={FIELD.description}>Description</FieldLabel>
					<Textarea
						id={FIELD.description}
						maxLength={MAP_DESCRIPTION_MAX}
						onChange={(e) =>
							set("description", e.target.value, FIELD.description)
						}
						placeholder="What the map is, where it came from, what makes it play well."
						rows={4}
						value={draft.description}
						{...form.invalid(FIELD.description)}
					/>
					{form.error(FIELD.description)}
					<FieldDescription className="text-right text-xs tabular-nums">
						{draft.description.length} of {MAP_DESCRIPTION_MAX}
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor={FIELD.workshop}>Workshop id</FieldLabel>
					<Input
						id={FIELD.workshop}
						inputMode="url"
						onChange={(e) => set("workshopId", e.target.value, FIELD.workshop)}
						placeholder="454118349 or the Workshop link"
						value={draft.workshopId}
						{...form.invalid(FIELD.workshop)}
					/>
					{form.error(FIELD.workshop)}
					{workshop ? (
						<FieldDescription className="text-xs">
							<a
								className="text-brand-text underline-offset-4 hover:underline"
								href={`https://steamcommunity.com/sharedfiles/filedetails/?id=${workshop}`}
								rel="noopener noreferrer"
								target="_blank"
							>
								Open {workshop} on the Workshop
							</a>
						</FieldDescription>
					) : null}
				</Field>
				<div className="flex flex-wrap items-center justify-end gap-2 md:col-span-2">
					{detail.updatedAt ? (
						<p className="text-muted-foreground mr-auto text-xs">
							<RelativeTime date={detail.updatedAt} prefix="Saved" withTitle />
							{detail.updatedBy ? ` by ${detail.updatedBy.name}` : ""}
						</p>
					) : null}
					{dirty ? (
						<Button
							onClick={() => setDraft(draftFromDetail(detail))}
							type="button"
							variant="ghost"
						>
							Discard changes
						</Button>
					) : null}
					<Button disabled={save.isPending} type="submit">
						{save.isPending ? "Saving" : "Save details"}
					</Button>
				</div>
			</form>
		</Panel>
	);
}
