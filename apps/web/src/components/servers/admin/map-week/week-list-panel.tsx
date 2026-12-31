"use client";

import { MAP_WEEK_LIST_MAX } from "@hype/contracts/staff-map-week";
import { parseMapNames } from "@hype/contracts/staff-maps-commands";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { ListOrderedIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel } from "@/lib/format";

import { LeaveGuard } from "../leave-guard";
import { isListChanged, useMapWeekChange } from "./map-week-queries";
import { followList, isDirty, isOutdated, loadList } from "./week-list-draft";

const FIELD = "map-week-list";

/** Why the typed list cannot be saved; null when it can. */
function listProblem(text: string): string | null {
	const { invalid, names } = parseMapNames(text);
	if (invalid.length > 0) {
		return `Not a map name: ${invalid[0]}`;
	}
	return names.length > MAP_WEEK_LIST_MAX
		? `Use at most ${MAP_WEEK_LIST_MAX} maps.`
		: null;
}

/**
 * The maps the weeks go through. `list` is the newest saved one: without typed
 * text the field follows it, typed text stays and the panel says it is old.
 */
export function WeekListPanel({
	canEdit,
	list,
}: {
	canEdit: boolean;
	list: readonly string[];
}) {
	const [draft, setDraft] = useState(() => loadList(list));
	const followed = followList(draft, list);
	if (followed !== draft) {
		setDraft(followed);
	}
	const { text } = draft;
	const dirty = isDirty(draft);
	const outdated = isOutdated(draft, list);
	const form = useFormErrors();
	const change = useMapWeekChange((saved) => setDraft(loadList(saved.list)));
	const save = () =>
		change.mutate(
			{
				body: { maps: parseMapNames(text).names, was: draft.base },
				done: "List saved",
				path: "list",
			},
			{
				onError: (error) => {
					if (isListChanged(error)) {
						setDraft((old) => ({ ...old, refused: true }));
					}
				},
			}
		);
	return (
		<Panel aria-label="The list" className="space-y-4">
			<PanelTitle
				hint={
					list.length > 0
						? `${countLabel(list.length, "map")}. Each week takes the first one that was not used yet, then the one used longest ago.`
						: "The list is empty: each week takes a community map from our map pools, the most played one first."
				}
				icon={ListOrderedIcon}
				title="The list"
			/>
			<form
				className="space-y-4"
				noValidate
				onSubmit={form.onSubmit(save, () => ({ [FIELD]: listProblem(text) }))}
			>
				<Field>
					<FieldLabel htmlFor={FIELD}>Map names, one per line</FieldLabel>
					<Textarea
						className="max-h-64"
						id={FIELD}
						onChange={(event) => {
							const { value } = event.target;
							setDraft((old) => ({ ...old, text: value }));
							form.clear(FIELD);
						}}
						placeholder={"koth_harvest_final\npl_upward"}
						readOnly={!canEdit || change.isPending}
						rows={6}
						spellCheck={false}
						value={text}
						{...form.invalid(FIELD)}
					/>
					{form.error(FIELD)}
					<FieldDescription>
						Maps from the map library. A new list counts from the next week on.
					</FieldDescription>
				</Field>
				<p
					aria-live="polite"
					className="text-sm text-warning empty:hidden"
					role="status"
				>
					{outdated
						? "Somebody else saved this list. Discard your changes to load the new version, then make them again."
						: null}
				</p>
				{canEdit ? (
					<div className="flex flex-wrap gap-2">
						<Button
							busy={change.isPending}
							disabled={!dirty || outdated}
							type="submit"
						>
							Save the list
						</Button>
						{dirty ? (
							<Button
								disabled={change.isPending}
								onClick={() => {
									setDraft(loadList(list));
									form.clear(FIELD);
								}}
								type="button"
								variant="outline"
							>
								<RotateCcwIcon />
								Discard
							</Button>
						) : null}
					</div>
				) : null}
			</form>
			<LeaveGuard
				description="Your changes to the list are not saved and are lost."
				dirty={canEdit && dirty}
			/>
		</Panel>
	);
}
