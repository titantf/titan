"use client";

import type { UpdateEmailPrefsRequest } from "@hype/contracts/email-prefs";
import {
	EMAIL_TOPIC_LABELS,
	EMAIL_TOPICS,
	type EmailCategory,
	type EmailStatus,
	type EmailTopic,
} from "@hype/contracts/email-topics";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import {
	errorMessage,
	SETTINGS_QUERY_KEY,
} from "@/components/core/use-settings";
import {
	CODE_LENGTH,
	cleanCode,
} from "@/components/security/two-step/code-input";
import { NewBadge } from "@/components/site/new-badge";
import { QueryError } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

/** Under the settings key, so saving the profile (new address) refetches it. */
const EMAIL_QUERY_KEY = [...SETTINGS_QUERY_KEY, "email"] as const;
const PATH = "/api/core/settings/email";

const CATEGORIES: {
	description: string;
	key: EmailCategory;
	label: string;
}[] = [
	{
		description:
			"Gifts, trade offers and completed trades, market sales and support replies.",
		key: "account",
		label: "Account activity",
	},
	{
		description: "Your monthly recap, season results and birthday mail.",
		key: "recap",
		label: "Recaps",
	},
	{
		description: "Site news and major updates.",
		key: "news",
		label: "News",
	},
	{
		description:
			"One email a day from 08:00 your time with the notifications you have not read, grouped by type.",
		key: "digest",
		label: "Daily digest",
	},
];

/** The switches as they were flipped, while that is being saved. */
const PREFS_VIEWS = [
	instantView<EmailStatus, UpdateEmailPrefsRequest, EmailStatus>({
		queryKey: EMAIL_QUERY_KEY,
		saved: (_data, _change, status) => status,
		show: (data, { topics, ...categories }) => ({
			...data,
			categories: { ...data.categories, ...categories },
			topics: { ...data.topics, ...topics },
		}),
	}),
];

/**
 * Settings → General → Email: confirm the contact email with a code, then
 * choose which optional mail to get. Receipts, bans and appeal results are
 * always sent to a confirmed address.
 */
export function EmailCard() {
	const t = useT();
	const queryClient = useQueryClient();
	const status = useQuery({
		queryFn: () => api.get<EmailStatus>(PATH),
		queryKey: EMAIL_QUERY_KEY,
	});
	const [code, setCode] = useState("");
	const onSaved = (next: EmailStatus) =>
		queryClient.setQueryData(EMAIL_QUERY_KEY, next);
	// The answer can be lost after the server did it: read what holds now.
	const onFailed = (error: unknown) => {
		toast.error(errorMessage(error));
		queryClient.invalidateQueries({ queryKey: EMAIL_QUERY_KEY });
	};
	const sendCode = useMutation({
		mutationFn: () => api.post<EmailStatus>(`${PATH}/verify/send`),
		onError: onFailed,
		onSuccess: (next) => {
			onSaved(next);
			setCode("");
			toast.success(
				t("Code sent to {address}", { address: next.address ?? "" })
			);
		},
	});
	const confirm = useMutation({
		mutationFn: () => api.post<EmailStatus>(`${PATH}/verify`, { code }),
		onError: onFailed,
		onSuccess: (next) => {
			onSaved(next);
			toast.success(t("Email confirmed"));
		},
	});
	const prefs = useInstantSave<UpdateEmailPrefsRequest, EmailStatus>({
		failed: () => t("{title} was not changed", { title: t("Email") }),
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: EMAIL_QUERY_KEY });
		},
		save: (body) => api.patch<EmailStatus>(`${PATH}/categories`, body),
		scope: EMAIL_QUERY_KEY,
		views: PREFS_VIEWS,
	});

	const { data } = status;
	if (!data && status.error) {
		return (
			<SettingsCard id="email-settings" title={t("Email")}>
				<QueryError
					error={status.error}
					onRetry={() => status.refetch()}
					title={t("Couldn't load your settings")}
				/>
			</SettingsCard>
		);
	}
	if (!data?.sendingEnabled) {
		return null;
	}
	return (
		<SettingsCard
			description={t(
				"Receipts, account activity and recaps from us. Receipts and ban or appeal notices always reach a confirmed address."
			)}
			id="email-settings"
			title={t("Email")}
		>
			{data.address ? (
				<SettingRow
					badge={
						data.verified ? (
							<Badge variant="secondary">{t("Confirmed")}</Badge>
						) : (
							<Badge variant="outline">{t("Not confirmed")}</Badge>
						)
					}
					description={
						data.verified
							? data.address
							: t("We only email {address} after you confirm it.", {
									address: data.address,
								})
					}
					label={t("Address")}
				>
					{data.verified ? null : (
						<Button
							busy={sendCode.isPending}
							onClick={() => sendCode.mutate()}
							size="sm"
							variant={data.codePending ? "ghost" : "outline"}
						>
							{data.codePending ? t("Send a new code") : t("Send code")}
						</Button>
					)}
				</SettingRow>
			) : (
				<SettingRow
					description={t(
						"Add your email in Profile above, then confirm it here."
					)}
					label={t("Address")}
				>
					<span className="text-muted-foreground text-sm">{t("None")}</span>
				</SettingRow>
			)}
			{data.codePending ? (
				<form
					className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
					onSubmit={(e) => {
						e.preventDefault();
						confirm.mutate();
					}}
				>
					<label className="text-sm" htmlFor="email-code">
						{t("Enter the 6-digit code we emailed you")}
					</label>
					<div className="flex gap-2">
						<Input
							autoComplete="one-time-code"
							className="w-32 font-mono tracking-widest"
							id="email-code"
							inputMode="numeric"
							// No maxLength: the browser would cut a pasted "123 456".
							onChange={(e) => setCode(cleanCode(e.target.value))}
							value={code}
						/>
						<Button
							busy={confirm.isPending}
							disabled={code.length !== CODE_LENGTH}
							size="sm"
							type="submit"
						>
							{t("Confirm")}
						</Button>
					</div>
				</form>
			) : null}
			{data.verified
				? CATEGORIES.map((c) => (
						<SettingRow
							description={t(c.description)}
							id={`setting-email-${c.key}`}
							inline
							key={c.key}
							label={t(c.label)}
						>
							<Switch
								aria-label={t(c.label)}
								checked={data.categories[c.key]}
								onCheckedChange={(on: boolean) => {
									const change: Partial<Record<EmailCategory, boolean>> = {
										[c.key]: on,
									};
									prefs.mutate(change);
								}}
							/>
						</SettingRow>
					))
				: null}
			{data.verified ? (
				<>
					<div className="scroll-mt-20 space-y-0.5 pt-4" id="email-types">
						<p className="font-medium text-sm">
							{t("Email by notification type")}
							<NewBadge anchor="email-types" className="ml-2 align-middle" />
						</p>
						<p className="text-muted-foreground text-sm">
							{t(
								"Turn off email for one kind of notification: its instant emails and its part of the daily digest."
							)}
						</p>
					</div>
					{EMAIL_TOPICS.map((topic) => (
						<SettingRow
							description={t(EMAIL_TOPIC_LABELS[topic].description)}
							inline
							key={topic}
							label={t(EMAIL_TOPIC_LABELS[topic].label)}
						>
							<Switch
								aria-label={t("{topic} emails", {
									topic: t(EMAIL_TOPIC_LABELS[topic].label),
								})}
								checked={data.topics[topic]}
								onCheckedChange={(on: boolean) => {
									const topics: Partial<Record<EmailTopic, boolean>> = {
										[topic]: on,
									};
									prefs.mutate({ topics });
								}}
							/>
						</SettingRow>
					))}
				</>
			) : null}
		</SettingsCard>
	);
}
