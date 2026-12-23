"use client";

import type {
	PlayerSettingKey,
	PlayerSettingsPatch,
	PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import { cn } from "@hype/ui/lib/utils";
import { type FormEvent, type ReactNode, useState } from "react";

import { SettingsCard } from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import { useSavePlayerSettings } from "@/components/core/use-player-settings";
import { errorMessage } from "@/components/core/use-settings";
import { useMe } from "@/hooks/use-me";
import { patchOf, type SettingValue } from "@/lib/player-settings";
import { toast } from "@/lib/toast";

import { InGamePreview } from "./in-game-preview";
import {
	changedIn,
	coloursOk,
	IN_GAME,
	keepNewer,
	PlusFields,
	PlusSaveBar,
} from "./plus-fields";

interface CardProps {
	data: SettingsResponse;
	settings: PlayerSettingsResponse;
}

/** The in-game settings next to the game screen they change. */
function InGameCard({
	children,
	data,
	description,
	stacked = false,
	values,
}: {
	children: ReactNode;
	data: SettingsResponse;
	description: string;
	/** In a dialog: always the screen over the settings, never beside them. */
	stacked?: boolean;
	values: PlayerSettingsResponse["values"];
}) {
	const { data: me } = useMe();
	return (
		<SettingsCard description={description} id="plus-in-game" title="In-game">
			<div
				className={cn(
					"grid gap-x-6 pt-3",
					!stacked &&
						"xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start"
				)}
			>
				<div className={cn("min-w-0", !stacked && "xl:sticky xl:top-20")}>
					<InGamePreview
						player={{
							level: data.identity.level,
							name: data.identity.name,
							plus: true,
							score: me?.profile?.score ?? null,
							status: data.general.statusText,
						}}
						values={values}
					/>
				</div>
				<div className="min-w-0">{children}</div>
			</div>
		</SettingsCard>
	);
}

/** Without Titan+: the in-game looks to try on the preview, nothing saved. */
export function PlusInGameTry({ data, settings }: CardProps) {
	const [draft, setDraft] = useState<PlayerSettingsPatch>({});
	const values = { ...settings.values, ...draft };
	return (
		<InGameCard
			data={data}
			description="Try a look on the screen. Saving it needs Titan+."
			values={values}
		>
			<PlusFields
				locked={[]}
				onChange={(key, value) =>
					setDraft((now) => ({ ...now, ...patchOf(key, value) }))
				}
				settings={IN_GAME}
				values={values}
			/>
		</InGameCard>
	);
}

/**
 * With Titan+: the chat title, trail and HUD colours, saved for the servers.
 * `only` keeps to some of them, for one perk's dialog in the shop.
 */
export function PlusInGameForm({
	data,
	only,
	settings,
}: CardProps & { only?: readonly PlayerSettingKey[] }) {
	const fields = only
		? IN_GAME.filter(({ key }) => only.includes(key))
		: IN_GAME;
	const [draft, setDraft] = useState<PlayerSettingsPatch>({});
	const [problem, setProblem] = useState<string | null>(null);
	const save = useSavePlayerSettings();
	const values = { ...settings.values, ...draft };
	const changed = changedIn(fields, values, settings.values);

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setProblem(null);
		const patch: PlayerSettingsPatch = Object.assign(
			{},
			...changed.map(({ key }) => patchOf(key, values[key]))
		);
		try {
			await save.mutateAsync(patch);
			setDraft(keepNewer(patch));
			toast.success("Settings saved");
		} catch (error) {
			setProblem(errorMessage(error));
		}
	};
	return (
		<form onSubmit={submit}>
			<InGameCard
				data={data}
				description="Shown on the game servers."
				stacked={only !== undefined}
				values={values}
			>
				<PlusFields
					locked={settings.lockedSettings}
					onChange={(key: PlayerSettingKey, value: SettingValue) =>
						setDraft((now) => ({ ...now, ...patchOf(key, value) }))
					}
					settings={fields}
					values={values}
				/>
				<PlusSaveBar
					disabled={!(coloursOk(fields, values) && changed.length > 0)}
					label="Save in-game look"
					problem={problem}
					saving={save.isPending}
				/>
			</InGameCard>
		</form>
	);
}
