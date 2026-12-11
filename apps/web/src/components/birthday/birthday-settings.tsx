"use client";

import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { useState } from "react";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
} from "@/components/core/setting-controls";
import { useSaveSettings } from "@/components/core/use-settings";
import { fmtDate } from "@/components/social/content-cards";
import type { Birthday, BirthdaySettings } from "./birthday";
import {
	daysInMonth,
	daysUntilBirthday,
	formatBirthday,
	isValidBirthday,
	MONTH_NAMES,
	untilText,
} from "./birthday";
import { BirthdayBox } from "./birthday-package";
import { BirthdayCake } from "./cake";

const MONTHS = [
	{ label: "Month", value: 0 },
	...MONTH_NAMES.map((label, i) => ({ label, value: i + 1 })),
];

const dayOptions = (month: number) => [
	{ label: "Day", value: 0 },
	...Array.from({ length: month ? daysInMonth(month) : 31 }, (_, i) => ({
		label: String(i + 1),
		value: i + 1,
	})),
];

/**
 * Settings > General: the player's birthday, day and month only, and whether
 * other players see it. A birthday can change once a year (the package comes
 * once a year), so the save asks for a second look and a locked birthday says
 * until when. Renders nothing until the settings API carries the fields.
 */
export function BirthdaySettingsCard({
	settings,
}: {
	settings: BirthdaySettings;
}) {
	if (settings.birthday === undefined) {
		return null;
	}
	return <Card settings={settings} />;
}

function Card({ settings }: { settings: BirthdaySettings }) {
	const saved = settings.birthday ?? null;
	const save = useSaveSettings("general");
	const [draft, setDraft] = useState<Birthday>(saved ?? { day: 0, month: 0 });
	const [confirm, setConfirm] = useState(false);
	const lockedUntil = settings.birthdayLockedUntil
		? new Date(settings.birthdayLockedUntil)
		: null;
	const locked = !!lockedUntil && lockedUntil.getTime() > Date.now();
	const valid = isValidBirthday(draft);
	const dirty =
		valid && (draft.day !== saved?.day || draft.month !== saved?.month);

	return (
		<SettingsCard
			description="Day and month only. We never ask for the year."
			title="Birthday"
		>
			<div className="bday-settings flex items-center gap-4 py-3">
				{saved ? (
					<BirthdayCake size={44} />
				) : (
					<BirthdayBox className="shrink-0" size={44} />
				)}
				<div className="min-w-0 flex-1 text-sm">
					{saved ? (
						<>
							<p className="font-semibold">{formatBirthday(saved)}</p>
							<p
								className="text-muted-foreground text-xs"
								suppressHydrationWarning
							>
								{untilText(daysUntilBirthday(saved))}
								{daysUntilBirthday(saved) === 0 ? ". Happy birthday!" : ""}
							</p>
						</>
					) : (
						<p className="text-muted-foreground">
							Add your birthday to get a free birthday package from Titan every
							year, and gifts from your faction.
						</p>
					)}
				</div>
			</div>

			<SettingRow
				description={
					locked && lockedUntil
						? `You can change it again on ${fmtDate(lockedUntil.toISOString())}.`
						: "You can change it once a year."
				}
				label="Date"
			>
				<OptionSelect
					aria-label="Birthday day"
					className="min-w-20"
					disabled={locked || save.isPending}
					onChange={(v) => {
						setConfirm(false);
						setDraft({ ...draft, day: Number(v) });
					}}
					options={dayOptions(draft.month)}
					value={draft.day}
				/>
				<OptionSelect
					aria-label="Birthday month"
					className="min-w-36"
					disabled={locked || save.isPending}
					onChange={(v) => {
						const month = Number(v);
						setConfirm(false);
						setDraft({
							day: Math.min(draft.day, month ? daysInMonth(month) : 31),
							month,
						});
					}}
					options={MONTHS}
					value={draft.month}
				/>
			</SettingRow>

			<SettingRow
				description="Shows a cake by your name on the day, tells your faction, and announces you when you join a server."
				label="Celebrate in public"
			>
				<Switch
					aria-label="Celebrate in public"
					checked={settings.birthdayPublic ?? true}
					disabled={save.isPending}
					onCheckedChange={(on) => save.mutate({ birthdayPublic: on })}
				/>
			</SettingRow>

			<div className="flex flex-wrap items-center justify-end gap-2 py-3">
				{saved && !locked ? (
					<Button
						disabled={save.isPending}
						onClick={() => {
							setDraft({ day: 0, month: 0 });
							save.mutate({ birthday: null });
						}}
						variant="ghost"
					>
						Remove
					</Button>
				) : null}
				{confirm ? (
					<p className="text-muted-foreground mr-auto text-xs">
						{formatBirthday(draft)}? You can't change it for a year.
					</p>
				) : null}
				<Button
					disabled={!dirty || locked || save.isPending}
					onClick={() => {
						if (!confirm) {
							setConfirm(true);
							return;
						}
						setConfirm(false);
						save.mutate({ birthday: draft });
					}}
				>
					{confirm ? "Yes, save it" : "Save birthday"}
				</Button>
			</div>
		</SettingsCard>
	);
}
