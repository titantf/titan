"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { qualityColor } from "@hype/contracts/items";
import {
	designerKindForItemType,
	isSoundKind,
} from "@hype/contracts/workshop-designer";
import { buttonVariants } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";
import { PictureField } from "@/components/core/picture-field";
import { SubmittedItemCard } from "./item-preview";
import { formDecisionOf } from "./item-type-help";
import { FormSection } from "./shared";
import { StudioButton } from "./studio/studio-button";
import type { StudioTool } from "./studio/studio-types";
import {
	Choice,
	Field,
	type SectionProps,
	TextField,
} from "./submission-fields";
import { priceCents, SUBMISSION_LIMITS } from "./submission-form-state";
import { RARITIES } from "./types";

/**
 * Name tags, dyes, chat lines, sounds, trails, emotes, badges and profile
 * looks are made in the Item Designer (/workshop/designer): this form links
 * there, and says so when editing one.
 */
function DesignerSection({
	designed,
	itemFunction,
	itemType,
	placed,
}: {
	designed: boolean;
	itemFunction: string | undefined;
	itemType: string;
	placed: boolean;
}) {
	const kind = designerKindForItemType(itemType, itemFunction);
	if (designed) {
		return (
			<FormSection step={5} title="Item Designer">
				<p className="text-sm">
					This item was made in the Item Designer. Its design (text, colours,
					sound, picture) stays as it is: this form changes everything around
					it.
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
				This item type ({kind.label}) is made in the Item Designer, with a live
				preview
				{isSoundKind(kind) ? " and the song cut to length for you" : ""}.
				{placed ? " It cannot be submitted from this form." : ""}
			</p>
			<Link
				className={cn(buttonVariants({ variant: "outline" }), "w-fit")}
				href={`/workshop/designer?kind=${kind.id}`}
			>
				Open the Item Designer
			</Link>
		</FormSection>
	);
}

/** Item types whose picture and file the Workshop studio can make (#468). */
const STUDIO: Readonly<
	Record<string, { hint: string; label: string; tool: StudioTool }>
> = {
	"AFK Sprite": {
		hint: "Make it here from a picture, a GIF or a short video. This fills in the image and the file.",
		label: "Make the sprite",
		tool: "sprite",
	},
};

/** The item's own fields, and the way to the Item Designer (#1344). */
export function ItemSections({
	form,
	set,
	itemTypes,
	designed,
	itemFunction,
	placed,
}: SectionProps & {
	designed: boolean;
	/** The stored function of the item being edited: which look it is. */
	itemFunction?: string;
	itemTypes: string[];
	/** A new item: its price is set under Where it goes (#1352). */
	placed: boolean;
}) {
	const needs = designed ? null : formDecisionOf(form.itemType);
	const studio = needs ? STUDIO[form.itemType] : undefined;
	return (
		<>
			<FormSection step={4} title="Item Details">
				<div className="grid gap-4 md:grid-cols-[1fr_auto]">
					<div className="grid gap-3">
						<div className="grid grid-cols-2 gap-3">
							<Field
								htmlFor="ws-itype"
								label={placed ? "Item Type *" : "Item Type"}
							>
								<Choice
									disabled={designed}
									id="ws-itype"
									label={itemTypeName}
									onChange={(v) => set("itemType", v)}
									options={itemTypes}
									placeholder="Select…"
									required={placed}
									value={form.itemType}
								/>
							</Field>
							<Field htmlFor="ws-irarity" label="Rarity">
								<Choice
									colorOf={qualityColor}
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
								maxLength={SUBMISSION_LIMITS.itemName}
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
						<Field
							hint={needs?.picture}
							htmlFor="ws-iimage"
							label={placed && needs ? "Image *" : "Image"}
						>
							<PictureField
								id="ws-iimage"
								onChange={(v) => set("itemImage", v)}
								preview={false}
								required={placed && needs !== null}
								value={form.itemImage}
							/>
						</Field>
						{studio ? (
							<StudioButton
								hint={studio.hint}
								itemType={form.itemType}
								// Another type starts over, with its own tool and preview.
								key={form.itemType}
								label={studio.label}
								onDone={({ file, image }) => {
									set("itemImage", image);
									set("file", file);
								}}
								tool={studio.tool}
							/>
						) : null}
						<Field htmlFor="ws-idesc" label="Description">
							<TextField
								id="ws-idesc"
								maxLength={SUBMISSION_LIMITS.itemDescription}
								onChange={(v) => set("itemDescription", v)}
								value={form.itemDescription}
							/>
						</Field>
					</div>
					<SubmittedItemCard
						caption={itemTypeName(form.itemType)}
						description={form.itemDescription}
						image={form.itemImage}
						name={form.itemName}
						price={placed ? undefined : priceCents(form.itemPrice)}
						rarity={form.itemRarity}
					/>
				</div>
			</FormSection>
			<DesignerSection
				designed={designed}
				itemFunction={itemFunction}
				itemType={form.itemType}
				placed={placed}
			/>
		</>
	);
}
