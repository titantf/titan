"use client";

import {
	type ServerTemplateList,
	TEMPLATE_DESCRIPTION_MAX,
	TEMPLATE_NAME_MAX,
} from "@hype/contracts/staff-server-templates";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";

import { poolHref } from "../map-pools/pool-queries";
import type { TemplateDraftState } from "./use-template-draft";

/** The value of "No pool" in the select: pool ids are never this. */
const NO_POOL = "none";
const LINK =
	"text-foreground underline-offset-4 hover:underline focus-visible:underline";

/** Name, note, and the map pool of a template. */
export function TemplateDetailsPanel({
	edit,
	list,
	canEdit,
}: {
	edit: TemplateDraftState;
	list: ServerTemplateList;
	canEdit: boolean;
}) {
	const { draft } = edit;
	const pools = new Map(list.pools.map((pool) => [pool.id, pool.name]));
	const poolValue = draft.poolId ?? NO_POOL;
	return (
		<Panel aria-label="Map pool" className="space-y-4">
			<PanelTitle title="Name and map pool" />
			<Field>
				<FieldLabel htmlFor="template-name">Name</FieldLabel>
				<Input
					autoComplete="off"
					id="template-name"
					maxLength={TEMPLATE_NAME_MAX}
					onChange={(e) => edit.setDraft({ name: e.target.value })}
					readOnly={!canEdit}
					value={draft.name}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor="template-description">Note for staff</FieldLabel>
				<Textarea
					id="template-description"
					maxLength={TEMPLATE_DESCRIPTION_MAX}
					onChange={(e) => edit.setDraft({ description: e.target.value })}
					placeholder={canEdit ? "What this template is for" : ""}
					readOnly={!canEdit}
					rows={2}
					value={draft.description}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor="template-pool">Map pool</FieldLabel>
				<OptionSelect
					aria-label="Map pool"
					disabled={!canEdit}
					id="template-pool"
					onValueChange={(value) =>
						edit.setDraft({ poolId: value === NO_POOL ? null : value })
					}
					options={[
						{
							label: "No pool: each server keeps its own",
							value: NO_POOL,
						},
						...list.pools.map(({ id, name }) => ({ label: name, value: id })),
					]}
					placeholder="A deleted pool"
					value={poolValue}
				/>
				{draft.poolId && pools.has(draft.poolId) ? (
					<p className="text-muted-foreground text-sm">
						Its maps:{" "}
						<Link className={LINK} href={poolHref(draft.poolId)}>
							{pools.get(draft.poolId)}
						</Link>
					</p>
				) : null}
			</Field>
		</Panel>
	);
}
