"use client";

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
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

type Category = "account" | "recap" | "news";

interface EmailStatus {
	address: string;
	categories: Record<Category, boolean>;
	codePending: boolean;
	sendingEnabled: boolean;
	verified: boolean;
}

/** Under the settings key, so saving the profile (new address) refetches it. */
const EMAIL_QUERY_KEY = [...SETTINGS_QUERY_KEY, "email"] as const;
const PATH = "/api/core/settings/email";

const CATEGORIES: { description: string; key: Category; label: string }[] = [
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
];

/**
 * Settings → General → Email: confirm the contact email with a code, then
 * choose which optional mail to get. Receipts, bans and appeal results are
 * always sent to a confirmed address.
 */
export function EmailCard() {
	const queryClient = useQueryClient();
	const status = useQuery({
		queryFn: () => api.get<EmailStatus>(PATH),
		queryKey: EMAIL_QUERY_KEY,
	});
	const [code, setCode] = useState("");
	const onSaved = (next: EmailStatus) =>
		queryClient.setQueryData(EMAIL_QUERY_KEY, next);
	const sendCode = useMutation({
		mutationFn: () => api.post<EmailStatus>(`${PATH}/verify/send`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (next) => {
			onSaved(next);
			setCode("");
			toast.success(`Code sent to ${next.address}`);
		},
	});
	const confirm = useMutation({
		mutationFn: () => api.post<EmailStatus>(`${PATH}/verify`, { code }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (next) => {
			onSaved(next);
			toast.success("Email confirmed");
		},
	});
	const prefs = useMutation({
		mutationFn: (body: Partial<Record<Category, boolean>>) =>
			api.patch<EmailStatus>(`${PATH}/categories`, body),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: onSaved,
	});

	const { data } = status;
	if (!data?.sendingEnabled) {
		return null;
	}
	return (
		<SettingsCard
			description="Receipts, account activity and recaps from us. Receipts and ban or appeal notices always reach a confirmed address."
			title="Email"
		>
			{data.address ? (
				<SettingRow
					badge={
						data.verified ? (
							<Badge variant="secondary">Confirmed</Badge>
						) : (
							<Badge variant="outline">Not confirmed</Badge>
						)
					}
					description={
						data.verified
							? data.address
							: `We only email ${data.address} after you confirm it.`
					}
					label="Address"
				>
					{data.verified ? null : (
						<Button
							disabled={sendCode.isPending}
							onClick={() => sendCode.mutate()}
							size="sm"
							variant={data.codePending ? "ghost" : "outline"}
						>
							{data.codePending ? "Send a new code" : "Send code"}
						</Button>
					)}
				</SettingRow>
			) : (
				<SettingRow
					description="Add your email in Profile above, then confirm it here."
					label="Address"
				>
					<span className="text-muted-foreground text-sm">None</span>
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
						Enter the 6-digit code we emailed you
					</label>
					<div className="flex gap-2">
						<Input
							autoComplete="one-time-code"
							className="w-32 font-mono tracking-widest"
							id="email-code"
							inputMode="numeric"
							maxLength={6}
							onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
							value={code}
						/>
						<Button
							disabled={code.length !== 6 || confirm.isPending}
							size="sm"
							type="submit"
						>
							Confirm
						</Button>
					</div>
				</form>
			) : null}
			{data.verified
				? CATEGORIES.map((c) => (
						<SettingRow description={c.description} key={c.key} label={c.label}>
							<Switch
								aria-label={c.label}
								checked={data.categories[c.key]}
								disabled={prefs.isPending}
								onCheckedChange={(on) => prefs.mutate({ [c.key]: on })}
							/>
						</SettingRow>
					))
				: null}
		</SettingsCard>
	);
}
