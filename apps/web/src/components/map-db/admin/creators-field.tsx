"use client";

import {
	MAP_CREATOR_NAME_MAX,
	MAP_CREATORS_MAX,
} from "@hype/contracts/maps-admin";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, XIcon } from "lucide-react";

import type { FormErrors } from "@/hooks/use-form-errors";
import type { CreatorDraft } from "./map-admin-logic";
import { FIELD } from "./map-admin-logic";

/** Creator rows: a name and an optional Steam id (links the titan profile). */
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
					className="hidden grid-cols-[1fr_1fr_2rem] gap-2 text-muted-foreground text-xs sm:grid"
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
					<div className="grid gap-2 sm:grid-cols-[1fr_1fr_2rem]" key={c.key}>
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
		</fieldset>
	);
}
