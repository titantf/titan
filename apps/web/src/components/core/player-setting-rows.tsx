"use client";

import type { PlayerSettingKey } from "@hype/contracts/player-settings";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useState } from "react";

import { useT } from "@/i18n/provider";
import { isColour } from "@/lib/hex-colour";
import type { ListedSetting, SettingValue } from "@/lib/player-settings";
import { hasPreview } from "@/lib/setting-previews";
import { settingAnchor } from "@/lib/settings-index";

import {
	ColourInput,
	LockBadge,
	type OnMoving,
	SettingSelect,
} from "./player-setting-controls";
import { SettingRow } from "./setting-controls";
import { SettingPreview } from "./setting-preview/setting-preview";
import { useLastSave } from "./use-player-settings";
import { errorMessage } from "./use-settings";

const SAVED_FOR_MS = 3000;

/** A card's "Saving…", "Saved" or "Not saved" for the settings it holds. */
export function SaveNote({ keys }: { keys: readonly PlayerSettingKey[] }) {
	const t = useT();
	const last = useLastSave(keys);
	const [seen, setSeen] = useState(0);
	const savedAt = last?.status === "success" ? last.at : 0;
	useEffect(() => {
		if (savedAt === 0) {
			return;
		}
		const timer = setTimeout(() => setSeen(savedAt), SAVED_FOR_MS);
		return () => clearTimeout(timer);
	}, [savedAt]);
	let text = "";
	if (last?.status === "pending") {
		text = t("Saving…");
	} else if (last?.status === "error") {
		text = t("Not saved. {problem}", { problem: errorMessage(last.error) });
	} else if (savedAt > seen) {
		text = t("Saved");
	}
	return (
		<p
			className={cn(
				"max-w-56 text-right text-xs",
				last?.status === "error" ? "text-destructive" : "text-muted-foreground"
			)}
			role="status"
		>
			{text}
		</p>
	);
}

type DraftSetting = Extract<ListedSetting, { type: "colour" | "text" }>;

/** Text and colours are typed first and saved with a button. */
function DraftControl({
	disabled,
	label,
	onChange,
	setting,
	value,
}: {
	disabled: boolean;
	label: string;
	onChange: (value: string, onSaved: () => void) => void;
	setting: DraftSetting;
	value: string;
}) {
	const t = useT();
	// Kept until the save is through, so a refused text is not lost.
	const [draft, setDraft] = useState<string | null>(null);
	const shown = draft ?? value;
	const valid = setting.type === "text" || isColour(shown, setting.alpha);
	return (
		<form
			className="flex w-full items-center gap-2 sm:w-72 sm:grow"
			onSubmit={(event) => {
				event.preventDefault();
				const next = shown.trim();
				setDraft(next);
				// What was typed while the save ran stays.
				onChange(next, () => setDraft((now) => (now === next ? null : now)));
			}}
		>
			{setting.type === "colour" ? (
				<ColourInput
					alpha={setting.alpha}
					disabled={disabled}
					label={label}
					onChange={setDraft}
					value={shown}
				/>
			) : (
				<Input
					aria-label={label}
					disabled={disabled}
					maxLength={setting.maxLength}
					onChange={(event) => setDraft(event.target.value)}
					value={shown}
				/>
			)}
			<Button
				disabled={disabled || !valid || shown.trim() === value}
				type="submit"
			>
				{t("Save")}
			</Button>
		</form>
	);
}

function SettingControl({
	disabled,
	label,
	lockedOptions,
	onChange,
	onMoving,
	setting,
	value,
}: {
	disabled: boolean;
	label: string;
	lockedOptions?: readonly (number | string)[];
	onChange: (value: SettingValue, onSaved?: () => void) => void;
	onMoving: OnMoving;
	setting: ListedSetting;
	value: SettingValue;
}) {
	switch (setting.type) {
		case "boolean": {
			const { inverted = false } = setting;
			return (
				<Switch
					aria-label={label}
					checked={Boolean(value) !== inverted}
					disabled={disabled}
					onCheckedChange={(on) => onChange(on !== inverted)}
				/>
			);
		}
		case "choice":
		case "integer":
			return (
				<SettingSelect
					disabled={disabled}
					label={label}
					lockedOptions={lockedOptions}
					onChange={onChange}
					onMoving={onMoving}
					setting={setting}
					value={value as number | string}
				/>
			);
		default:
			return (
				<DraftControl
					disabled={disabled}
					label={label}
					onChange={onChange}
					setting={setting}
					value={String(value)}
				/>
			);
	}
}

/** What the drawing shows: where the switch stands, or the value. */
const shownValue = (setting: ListedSetting, value: SettingValue) =>
	setting.type === "boolean"
		? Boolean(value) !== (setting.inverted ?? false)
		: value;

/**
 * One setting of the shared list as a settings line: its name and
 * description, a small drawing when it changes how something looks, the
 * control its type asks for, and when the player may not change it the control
 * off with the reason beside the name.
 */
export function PlayerSettingRow({
	className,
	description,
	disabled = false,
	label,
	locked = false,
	lockedOptions,
	onChange,
	setting,
	value,
}: {
	className?: string;
	/** In place of the list's description. */
	description?: ReactNode;
	/** Off for now because of another setting, not locked for the player. */
	disabled?: boolean;
	/** In place of the list's name. */
	label?: string;
	locked?: boolean;
	lockedOptions?: readonly (number | string)[];
	onChange: (value: SettingValue, onSaved?: () => void) => void;
	setting: ListedSetting;
	value: SettingValue;
}) {
	const t = useT();
	const [moving, setMoving] = useState<number | null>(null);
	const name = t(label ?? setting.label);
	const about = description ?? setting.description;
	const seasonal = setting.type === "boolean" && setting.seasonal;
	return (
		<SettingRow
			badge={
				locked || seasonal ? (
					<>
						{seasonal ? (
							<Badge variant="secondary">{t("Seasonal")}</Badge>
						) : null}
						{locked ? <LockBadge access={setting.access} /> : null}
					</>
				) : undefined
			}
			className={className}
			description={typeof about === "string" ? t(about) : about}
			id={settingAnchor(setting.key)}
			inline={setting.type === "boolean"}
			label={name}
			preview={
				hasPreview(setting.key) ? (
					<SettingPreview
						id={setting.key}
						value={moving ?? shownValue(setting, value)}
					/>
				) : undefined
			}
		>
			<SettingControl
				disabled={locked || disabled}
				label={name}
				lockedOptions={lockedOptions}
				onChange={onChange}
				onMoving={setMoving}
				setting={setting}
				value={value}
			/>
		</SettingRow>
	);
}
