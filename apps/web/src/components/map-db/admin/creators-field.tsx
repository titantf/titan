"use client";

import {
	MAP_CREATOR_NAME_MAX,
	MAP_CREATORS_MAX,
} from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { PickerShell } from "@/components/admin/pickers/picker-shell";
import { PlayerSearch } from "@/components/admin/pickers/player-search";
import type { FormErrors } from "@/hooks/use-form-errors";

import { type CreatorDraft, FIELD } from "./map-admin-logic";

/**
 * Creator rows: a name and an optional Steam id (links the titan profile).
 * "Find player" fills both from the staff player search; the boxes stay, as
 * a map's maker may never have joined titan.
 */
export function CreatorsField({
	creators,
	form,
	onAdd,
	onChange,
	onRemove,
}: {
	creators: CreatorDraft[];
	form: Pick<FormErrors, "clear" | "error" | "invalid">;
	onAdd: () => void;
	onChange: (key: number, patch: Partial<Omit<CreatorDraft, "key">>) => void;
	onRemove: (key: number) => void;
}) {
	// The row the player search fills.
	const [finding, setFinding] = useState<CreatorDraft | null>(null);
	return (
		<fieldset className="space-y-2 md:col-span-2">
			<legend className="mb-1.5 font-medium text-sm">Creators</legend>
			{creators.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No creators yet. The map page leaves the line out.
				</p>
			) : (
				<div
					aria-hidden
					className="hidden grid-cols-[1fr_1fr_4.5rem] gap-2 text-muted-foreground text-xs sm:grid"
				>
					<span>Name</span>
					<span>Steam id, optional</span>
				</div>
			)}
			{creators.map((c, i) => {
				const nameId = FIELD.creatorName(c.key);
				const steamId = FIELD.creatorSteam(c.key);
				const n = i + 1;
				return (
					<div className="grid gap-2 sm:grid-cols-[1fr_1fr_4.5rem]" key={c.key}>
						<div className="space-y-1">
							<Input
								aria-label={`Creator ${n} name`}
								id={nameId}
								maxLength={MAP_CREATOR_NAME_MAX}
								onChange={(e) => {
									onChange(c.key, { name: e.target.value });
									form.clear(nameId);
								}}
								placeholder="Name"
								value={c.name}
								{...form.invalid(nameId)}
							/>
							{form.error(nameId)}
						</div>
						<div className="space-y-1">
							<Input
								aria-label={`Creator ${n} Steam id, optional`}
								id={steamId}
								inputMode="url"
								onChange={(e) => {
									onChange(c.key, { steamId: e.target.value });
									form.clear(steamId);
								}}
								placeholder="7656119... or profile link"
								value={c.steamId}
								{...form.invalid(steamId)}
							/>
							{form.error(steamId)}
						</div>
						<div className="flex gap-1">
							<Button
								aria-label={`Find creator ${n} among Titan players`}
								onClick={() => setFinding(c)}
								size="icon"
								title="Find player"
								type="button"
								variant="outline"
							>
								<SearchIcon />
							</Button>
							<Button
								aria-label={`Remove creator ${c.name.trim() || n}`}
								onClick={() => onRemove(c.key)}
								size="icon"
								type="button"
								variant="ghost"
							>
								<XIcon />
							</Button>
						</div>
					</div>
				);
			})}
			<Button
				disabled={creators.length >= MAP_CREATORS_MAX}
				onClick={onAdd}
				size="sm"
				type="button"
				variant="outline"
			>
				<PlusIcon /> Add creator
			</Button>
			<PickerShell
				description="Fills the creator's Steam id, and the name when it is empty."
				onOpenChange={(open) => (open ? null : setFinding(null))}
				open={finding !== null}
				title="Find a creator"
			>
				<PlayerSearch
					onPick={(user) => {
						if (!finding) {
							return;
						}
						onChange(finding.key, {
							name:
								finding.name.trim() || user.name.slice(0, MAP_CREATOR_NAME_MAX),
							steamId: user.steamId,
						});
						form.clear(FIELD.creatorName(finding.key));
						form.clear(FIELD.creatorSteam(finding.key));
						setFinding(null);
					}}
				/>
			</PickerShell>
		</fieldset>
	);
}
