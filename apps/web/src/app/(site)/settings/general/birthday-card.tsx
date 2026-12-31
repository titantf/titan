"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
} from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import {
	errorMessage,
	SETTINGS_QUERY_KEY,
} from "@/components/core/use-settings";
import { PlayerName } from "@/components/flair/player-name";
import { useI18n, useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import { isTimeZone } from "@/lib/zone";

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

/** Most days in each month (February allows the 29th; it counts on the 28th in other years). */
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const monthOptions = (t: Translate) => [
	{ label: t("Month"), value: 0 },
	...MONTHS.map((label, i) => ({ label: t(label), value: i + 1 })),
];

const dayOptions = (month: number, t: Translate) => [
	{ label: t("Day"), value: 0 },
	...Array.from({ length: month ? MONTH_DAYS[month - 1] : 31 }, (_, i) => ({
		label: String(i + 1),
		value: i + 1,
	})),
];

/**
 * The zone the card counts in. The server draws this card too, and its own
 * zone is not the player's: with the account's, both write the same words.
 */
const zoneOf = ({ general }: SettingsResponse) =>
	isTimeZone(general.timezone) ? general.timezone : "UTC";

/** How the card writes its dates. */
interface Dates {
	locale: string;
	timeZone: string;
}

const longDate = (iso: string, { locale, timeZone }: Dates) =>
	new Date(iso).toLocaleDateString(locale, {
		day: "numeric",
		month: "long",
		timeZone,
		year: "numeric",
	});

const timeOf = (iso: string, { locale, timeZone }: Dates) =>
	new Date(iso).toLocaleString(locale, {
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		month: "short",
		timeZone,
	});

/** What removing costs: the lock stays without a birthday (#2142). */
function addAgainText(
	saved: SettingsResponse["birthday"],
	t: Translate,
	dates: Dates
) {
	if (saved.lockedUntil) {
		return t("You can't add a birthday again until {date}.", {
			date: longDate(saved.lockedUntil, dates),
		});
	}
	if (saved.editableUntil) {
		return t("You can add it again until {time}. After that, not for a year.", {
			time: timeOf(saved.editableUntil, dates),
		});
	}
	return t("You can add it again at any time.");
}

/**
 * Settings > General: the player's birthday (opt in). Rules live on the
 * server (services/core/birthday.ts): free to fix for 24 hours, then locked
 * for a year; removing keeps the lock.
 */
export function BirthdayCard({ data }: { data: SettingsResponse }) {
	const t = useT();
	const { locale } = useI18n();
	const zone = zoneOf(data);
	const dates: Dates = {
		// The site writes English dates the British way.
		locale: locale === "en" ? "en-GB" : locale,
		timeZone: zone,
	};
	const saved = data.birthday;
	/** What the player chose and has not saved: the saved day can come later. */
	const [picked, setPicked] = useState<{ day: number; month: number } | null>(
		null
	);
	const { day, month } = picked ?? {
		day: saved.day ?? 0,
		month: saved.month ?? 0,
	};
	const queryClient = useQueryClient();
	/** Shows the saved day now; when it can change again comes with the reload. */
	const show = (next: { day: number | null; month: number | null }) => {
		queryClient.setQueryData<SettingsResponse>(
			SETTINGS_QUERY_KEY,
			(old) => old && { ...old, birthday: { ...old.birthday, ...next } }
		);
		queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
		queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
	};
	// The answer can be lost after the server did it: read what holds now.
	const onFailed = (error: unknown) => {
		toast.error(errorMessage(error));
		queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
		queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
	};
	const save = useMutation({
		mutationFn: () =>
			api.put<{ ok: true }>("/api/core/settings/birthday", { day, month }),
		onError: onFailed,
		onSuccess: () => {
			toast.success(t("Birthday saved"));
			show({ day, month });
			setPicked(null);
		},
	});
	const remove = useMutation({
		mutationFn: () => api.delete<{ ok: true }>("/api/core/settings/birthday"),
		onError: onFailed,
		onSuccess: () => {
			toast.success(t("Birthday removed"));
			show({ day: null, month: null });
			setPicked(null);
		},
	});

	const locked = saved.lockedUntil !== null;
	const busy = save.isPending || remove.isPending;
	const complete = month > 0 && day > 0;
	const changed = month !== (saved.month ?? 0) || day !== (saved.day ?? 0);

	let rule: string;
	if (locked && saved.lockedUntil) {
		rule = t("You can change it again on {date}.", {
			date: longDate(saved.lockedUntil, dates),
		});
	} else if (saved.editableUntil) {
		rule = t(
			"You can still fix it until {time}. After that it stays for a year.",
			{ time: timeOf(saved.editableUntil, dates) }
		);
	} else {
		rule = t(
			"You can fix it for 24 hours after saving. After that it stays for a year."
		);
	}

	return (
		<SettingsCard
			description={t(
				"Day and month only, never the year. On the day your name gets a birthday badge here and in game chat, and you're on the home page."
			)}
			id="birthday"
			title={t("Birthday")}
		>
			<SettingRow
				description={
					<>
						{locked ? (
							<LockIcon aria-hidden="true" className="mr-1 inline size-3" />
						) : null}
						{rule}
					</>
				}
				id="setting-birthday"
				label={t("Your birthday")}
			>
				<OptionSelect
					aria-label={t("Birthday month")}
					className="min-w-36"
					disabled={locked || busy}
					onChange={(next) => {
						const m = Number(next);
						const tooLate = m > 0 && day > MONTH_DAYS[m - 1];
						setPicked({ day: tooLate ? 0 : day, month: m });
					}}
					options={monthOptions(t)}
					value={month}
				/>
				<OptionSelect
					aria-label={t("Birthday day")}
					className="min-w-20"
					disabled={locked || busy}
					onChange={(next) => setPicked({ day: Number(next), month })}
					options={dayOptions(month, t)}
					value={day}
				/>
			</SettingRow>
			<SettingRow
				description={[
					t(
						"It runs from midnight to midnight in {zone}, your timezone under Preferences.",
						{ zone: zone.replace(/_/g, " ") }
					),
					data.privacy.privateProfile
						? t(
								"Your profile is private, so the home page leaves you out. The badge still shows."
							)
						: "",
				]
					.filter(Boolean)
					.join(" ")}
				id="setting-birthday-day"
				label={t("On the day")}
			>
				<span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-medium text-sm">
					<PlayerName birthday nameColor={data.plus.nameColor}>
						{data.identity.name}
					</PlayerName>
				</span>
			</SettingRow>
			<div className="flex justify-end gap-2 py-3">
				{saved.month ? (
					<ConfirmButton
						busy={busy}
						confirmLabel={t("Remove birthday")}
						description={addAgainText(saved, t, dates)}
						destructive
						onConfirm={() => remove.mutate()}
						size="default"
						title={t("Remove your birthday?")}
						variant="ghost"
					>
						{t("Remove birthday")}
					</ConfirmButton>
				) : null}
				<Button
					busy={busy}
					disabled={locked || !complete || !changed}
					onClick={() => save.mutate()}
					type="button"
				>
					{t("Save birthday")}
				</Button>
			</div>
		</SettingsCard>
	);
}
