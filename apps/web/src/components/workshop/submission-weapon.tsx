"use client";

import { qualityColor } from "@hype/contracts/items";

import { PictureField } from "@/components/core/picture-field";
import { SubmittedItemCard } from "./item-preview";
import { FormSection } from "./shared";
import {
	Choice,
	Field,
	MultiCheck,
	RowsEditor,
	type SectionProps,
	TextField,
} from "./submission-fields";
import { SUBMISSION_LIMITS } from "./submission-form-state";
import { RARITIES, TF2_CLASSES, WEAPON_SLOTS } from "./types";

/** The weapon's own details and its stats. */
export function WeaponSections({ form, set }: SectionProps) {
	const caption = [form.weaponSlot, form.weaponClass.join(", ")]
		.filter(Boolean)
		.join(" · ");
	return (
		<>
			<FormSection step={4} title="Weapon details">
				<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
					<div className="grid min-w-0 gap-3">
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
									colorOf={qualityColor}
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
								maxLength={SUBMISSION_LIMITS.itemName}
								onChange={(v) => set("weaponName", v)}
								value={form.weaponName}
							/>
						</Field>
						<Field htmlFor="ws-wimage" label="Image">
							<PictureField
								id="ws-wimage"
								onChange={(v) => set("weaponImage", v)}
								preview={false}
								value={form.weaponImage}
							/>
						</Field>
						<Field htmlFor="ws-wdesc" label="Description">
							<TextField
								id="ws-wdesc"
								maxLength={SUBMISSION_LIMITS.itemDescription}
								onChange={(v) => set("weaponDescription", v)}
								value={form.weaponDescription}
							/>
						</Field>
					</div>
					<SubmittedItemCard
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
				title="Weapon stats"
			>
				<RowsEditor
					addLabel="Add stat"
					blank={{ description: "", type: "" }}
					columns={[
						{
							key: "type",
							maxLength: SUBMISSION_LIMITS.statType,
							placeholder: "Color: red|blue",
						},
						{
							key: "description",
							maxLength: SUBMISSION_LIMITS.statDescription,
							placeholder: "+50% Damage",
						},
					]}
					gridClass="sm:grid-cols-[1fr_2fr_auto]"
					max={SUBMISSION_LIMITS.stats}
					onChange={(v) => set("stats", v)}
					rows={form.stats}
				/>
			</FormSection>
		</>
	);
}
