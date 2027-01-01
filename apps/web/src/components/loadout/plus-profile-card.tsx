"use client";

import type {
	PlayerSettingKey,
	PlayerSettingsPatch,
	PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import { isLifetimePlus } from "@hype/contracts/plus-support";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	InputGroupText,
} from "@hype/ui/components/input-group";
import { Label } from "@hype/ui/components/label";
import { SparklesIcon } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import { PictureField } from "@/components/core/picture-field";
import {
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "@/components/core/use-player-settings";
import { errorMessage, useSaveSettings } from "@/components/core/use-settings";
import { QueryError } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { formatDate } from "@/lib/format";
import { colourStyle } from "@/lib/hex-colour";
import { patchOf, type SettingValue } from "@/lib/player-settings";
import { toast } from "@/lib/toast";

import {
	changedIn,
	coloursOk,
	keepNewer,
	nothing,
	ON_PROFILE,
	PlusFields,
	PlusSaveBar,
} from "./plus-fields";

interface CardProps {
	data: SettingsResponse;
	/** After a save, e.g. to draw the page behind again. */
	onSaved?: () => void;
	settings: PlayerSettingsResponse;
}

/** What still shows after Titan+ ends: it can be taken off then (#6478). */
const KEPT = [
	{ key: "customUrl", label: "Profile URL" },
	{ key: "background", label: "Profile banner" },
] as const;

/**
 * The Titan+ options of your profile: its address, banner and name colour.
 * One card, drawn on the Titan+ page, in the Loadout, in Settings > General
 * and in "Edit profile"; each reads and saves the same settings.
 */
export function PlusProfileCard({
	data,
	getLink = true,
	onSaved,
	settings,
}: CardProps & {
	/** Without Titan+: a Get Titan+ link on the card. */
	getLink?: boolean;
}) {
	const t = useT();
	const takeOff = useSaveSettings("plus");
	return data.plus.active ? (
		<PlusProfileForm data={data} onSaved={onSaved} settings={settings} />
	) : (
		<SettingsCard
			action={
				getLink ? (
					<Link className={buttonVariants({ size: "sm" })} href="/plus">
						<SparklesIcon />
						{t("Get Titan+")}
					</Link>
				) : undefined
			}
			description={t("Profile URL, banner and name colour come with Titan+.")}
			id="plus-profile"
			title={t("Titan+ profile")}
		>
			{KEPT.filter(({ key }) => data.plus[key]).map(({ key, label }) => (
				<SettingRow inline key={key} label={t(label)}>
					<Button
						aria-label={`${t("Remove")}: ${t(label)}`}
						disabled={takeOff.isPending}
						onClick={() =>
							takeOff.mutate({ [key]: "" }, { onSuccess: () => onSaved?.() })
						}
						size="sm"
						variant="outline"
					>
						{t("Remove")}
					</Button>
				</SettingRow>
			))}
			<PlusFields
				locked={settings.lockedSettings}
				onChange={nothing}
				settings={ON_PROFILE}
				values={settings.values}
			/>
		</SettingsCard>
	);
}

/** The card where the account settings are already loaded (Settings > General). */
export function PlusProfileSettings({
	data,
	onSaved,
}: Omit<CardProps, "settings">) {
	const t = useT();
	const settings = usePlayerSettings({ onFocus: true });
	if (settings.isPending) {
		return <SettingsSkeleton rows={2} />;
	}
	if (!settings.data) {
		return (
			<QueryError
				error={settings.error}
				onRetry={() => settings.refetch()}
				title={t("Couldn't load your Titan+ settings")}
			/>
		);
	}
	return (
		<PlusProfileCard data={data} onSaved={onSaved} settings={settings.data} />
	);
}

function PlusProfileForm({ data, onSaved, settings }: CardProps) {
	const t = useT();
	// The profile address and banner are not in the shared list. Only what the
	// player changed is kept: the saved ones can come after the first draw.
	const [edits, setEdits] = useState<{
		background?: string;
		customUrl?: string;
	}>({});
	const form = {
		background: edits.background ?? data.plus.background,
		customUrl: edits.customUrl ?? data.plus.customUrl,
	};
	const [draft, setDraft] = useState<PlayerSettingsPatch>({});
	const [problem, setProblem] = useState<string | null>(null);
	const saveProfile = useSaveSettings("plus", { silent: true });
	const saveSettings = useSavePlayerSettings();
	const saving = saveProfile.isPending || saveSettings.isPending;
	const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
		setEdits((now) => ({ ...now, [key]: value }));

	const values = { ...settings.values, ...draft };
	const changed = changedIn(ON_PROFILE, values, settings.values);
	// Only what differs is sent: another tab may have changed the other one.
	const profilePatch = {
		...(form.background === data.plus.background
			? {}
			: { background: form.background }),
		...(form.customUrl === data.plus.customUrl
			? {}
			: { customUrl: form.customUrl }),
	};
	const profileChanged = Object.keys(profilePatch).length > 0;

	const submit = async (event: FormEvent) => {
		event.preventDefault();
		setProblem(null);
		const patch: PlayerSettingsPatch = Object.assign(
			{},
			...changed.map(({ key }) => patchOf(key, values[key]))
		);
		try {
			// The address first: it can be taken, and then nothing is saved.
			if (profileChanged) {
				await saveProfile.mutateAsync(profilePatch);
				// From here the saved ones show; what was typed since stays.
				setEdits(({ background, customUrl }) => ({
					background: background === form.background ? undefined : background,
					customUrl: customUrl === form.customUrl ? undefined : customUrl,
				}));
			}
			if (changed.length > 0) {
				await saveSettings.mutateAsync(patch);
			}
			setDraft(keepNewer(patch));
			toast.success(t("Settings saved"));
			onSaved?.();
		} catch (error) {
			setProblem(errorMessage(error));
		}
	};
	return (
		<form onSubmit={submit}>
			<SettingsCard
				description={
					data.plus.plusUntil && !isLifetimePlus(data.plus.plusUntil)
						? t("Titan+ active until {date}.", {
								date: formatDate(data.plus.plusUntil),
							})
						: t("Titan+ active.")
				}
				id="plus-profile"
				title={t("Titan+ profile")}
			>
				<PlusFields
					before={
						<>
							<div className="space-y-1.5" id="setting-plus-url">
								<Label htmlFor="custom-url">{t("Profile URL")}</Label>
								<InputGroup>
									<InputGroupAddon>
										<InputGroupText className="font-mono text-xs">
											/p/
										</InputGroupText>
									</InputGroupAddon>
									<InputGroupInput
										id="custom-url"
										maxLength={32}
										onChange={(e) =>
											set(
												"customUrl",
												e.target.value.replace(/[^a-z0-9]/gi, "")
											)
										}
										placeholder={t("yourname")}
										value={form.customUrl}
									/>
								</InputGroup>
							</div>
							<div className="space-y-1.5" id="setting-plus-banner">
								<Label htmlFor="banner">{t("Profile banner")}</Label>
								<PictureField
									id="banner"
									maxLength={512}
									onChange={(address) => set("background", address.trim())}
									value={form.background}
								/>
							</div>
						</>
					}
					locked={settings.lockedSettings}
					onChange={(key: PlayerSettingKey, value: SettingValue) =>
						setDraft((now) => ({ ...now, ...patchOf(key, value) }))
					}
					settings={ON_PROFILE}
					values={values}
				/>
				<SettingRow label={t("Preview")}>
					<span className="font-medium" style={colourStyle(values.nameColor)}>
						{data.identity.name}
					</span>
				</SettingRow>
				<PlusSaveBar
					disabled={
						!(
							coloursOk(ON_PROFILE, values) &&
							(changed.length > 0 || profileChanged)
						)
					}
					label={t("Save profile")}
					problem={problem}
					saving={saving}
				/>
			</SettingsCard>
		</form>
	);
}
