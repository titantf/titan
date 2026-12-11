"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockIcon } from "lucide-react";
import { useState } from "react";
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
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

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

const MONTH_OPTIONS = [
	{ label: "Month", value: 0 },
	...MONTHS.map((label, i) => ({ label, value: i + 1 })),
];

const dayOptions = (month: number) => [
	{ label: "Day", value: 0 },
	...Array.from({ length: month ? MONTH_DAYS[month - 1] : 31 }, (_, i) => ({
		label: String(i + 1),
		value: i + 1,
	})),
];

const longDate = (iso: string) =>
	new Date(iso).toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		year: "numeric",
	});

const timeOf = (iso: string) =>
	new Date(iso).toLocaleString("en-GB", {
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		month: "short",
	});

/**
 * Settings > General: the player's birthday (opt in). Rules live on the
 * server (services/core/birthday.ts): free to fix for 24 hours, then locked
 * for a year; removing keeps the lock.
 */
export function BirthdayCard({ data }: { data: SettingsResponse }) {
	const saved = data.birthday;
	const [month, setMonth] = useState(saved.month ?? 0);
	const [day, setDay] = useState(saved.day ?? 0);
	const queryClient = useQueryClient();
	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY }),
			queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
		]);
	const save = useMutation({
		mutationFn: () =>
			api.put<{ ok: true }>("/api/core/settings/birthday", { day, month }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("Birthday saved");
			await refresh();
		},
	});
	const remove = useMutation({
		mutationFn: () => api.delete<{ ok: true }>("/api/core/settings/birthday"),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			setMonth(0);
			setDay(0);
			toast.success("Birthday removed");
			await refresh();
		},
	});

	const locked = saved.lockedUntil !== null;
	const busy = save.isPending || remove.isPending;
	const complete = month > 0 && day > 0;
	const changed = month !== (saved.month ?? 0) || day !== (saved.day ?? 0);
	const zone = data.general.timezone || "UTC";

	let rule: string;
	if (locked && saved.lockedUntil) {
		rule = `You can change it again on ${longDate(saved.lockedUntil)}.`;
	} else if (saved.editableUntil) {
		rule = `You can still fix it until ${timeOf(saved.editableUntil)}. After that it stays for a year.`;
	} else {
		rule =
			"You can fix it for 24 hours after saving. After that it stays for a year.";
	}

	return (
		<SettingsCard
			description="Day and month only, never the year. On the day your name gets a birthday badge here and in game chat, and you're on the home page."
			title="Birthday"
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
				label="Your birthday"
			>
				<OptionSelect
					aria-label="Birthday month"
					className="min-w-36"
					disabled={locked || busy}
					onChange={(next) => {
						const m = Number(next);
						setMonth(m);
						if (m && day > MONTH_DAYS[m - 1]) {
							setDay(0);
						}
					}}
					options={MONTH_OPTIONS}
					value={month}
				/>
				<OptionSelect
					aria-label="Birthday day"
					className="min-w-20"
					disabled={locked || busy}
					onChange={(next) => setDay(Number(next))}
					options={dayOptions(month)}
					value={day}
				/>
			</SettingRow>
			<SettingRow
				description={`It runs from midnight to midnight in ${zone.replace(/_/gu, " ")}, your timezone under Preferences.${
					data.privacy.privateProfile
						? " Your profile is private, so the home page leaves you out. The badge still shows."
						: ""
				}`}
				label="On the day"
			>
				<span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-medium text-sm">
					<PlayerName birthday nameColor={data.plus.nameColor}>
						{data.identity.name}
					</PlayerName>
				</span>
			</SettingRow>
			<div className="flex justify-end gap-2 py-3">
				{saved.month ? (
					<Button
						disabled={busy}
						onClick={() => remove.mutate()}
						type="button"
						variant="ghost"
					>
						Remove birthday
					</Button>
				) : null}
				<Button
					disabled={locked || busy || !complete || !changed}
					onClick={() => save.mutate()}
					type="button"
				>
					Save birthday
				</Button>
			</div>
		</SettingsCard>
	);
}
