"use client";

import type { AutoSeedRules } from "@hype/contracts/auto-seed";
import type { WelcomeBoostRules } from "@hype/contracts/welcome-boost";
import { Button } from "@hype/ui/components/button";
import { Card, CardContent } from "@hype/ui/components/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { AutoSeedForm } from "./auto-seed-form";
import { withoutSaved } from "./config-patch";
import { PlayerAlertForm } from "./player-alert-form";
import { ReferralClaimForm } from "./referral-claim-form";
import { WeeklyDropsForm } from "./weekly-drops-form";
import { WelcomeBoostForm } from "./welcome-boost-form";

interface Config {
	fastDlBaseUrl: string;
	mapRequestWebhookUrl: string;
	seedRoleId: string;
	seedWebhookUrl: string;
	siteUrl: string;
}

type Patch = Partial<Record<keyof Config, string>>;

/** The whole answer: the texts of this form, the Auto seed, player alert, referral, weekly drops and welcome boost numbers. */
type ConfigResponse = Config & {
	autoSeed: AutoSeedRules;
	playerAlertAbove: number;
	referralClaimDays: number;
	weeklyDrops: number;
	welcomeBoost: WelcomeBoostRules;
};

const KEY = ["servers", "admin", "config"] as const;
const WEBHOOKS = [
	["seedWebhookUrl", "Seed (looking for players) webhook"],
	["mapRequestWebhookUrl", "Map request webhook"],
] as const;

/**
 * Integration settings legacy hardcoded (webhooks, role ping, FastDL). No
 * hand-typed cost goal: the goal is the real server cost (#954).
 */
export function ConfigPanel() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<ConfigResponse>("/api/servers/admin/config"),
		queryKey: KEY,
	});
	const [patch, setPatch] = useState<Patch>({});
	const save = useMutation({
		mutationFn: (sent: Patch) => api.put("/api/servers/admin/config", sent),
		onError: (e) => toast.error(e instanceof ApiError ? e.message : "Error"),
		onSuccess: async (_answer, sent) => {
			// First the stored values, so no field shows its old text again.
			await queryClient.invalidateQueries({ queryKey: KEY });
			setPatch((typed) => withoutSaved(typed, sent));
			toast.success("Saved");
		},
	});
	// What is loaded stays when a later refresh fails.
	if (error && !data) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the configuration"
			/>
		);
	}
	if (!data) {
		return <Skeleton className="h-96 w-full" />;
	}
	const value = (key: keyof Config) => patch[key] ?? String(data[key] ?? "");
	const input = (key: keyof Config, label: string, hint?: string) => (
		<Field key={key}>
			<FieldLabel htmlFor={`cfg-${key}`}>{label}</FieldLabel>
			<Input
				id={`cfg-${key}`}
				onChange={(e) => setPatch((p) => ({ ...p, [key]: e.target.value }))}
				value={value(key)}
			/>
			{hint ? <FieldDescription>{hint}</FieldDescription> : null}
		</Field>
	);
	return (
		<div className="grid gap-6">
			<Card>
				<CardContent>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							save.mutate(patch);
						}}
					>
						<FieldGroup>
							{input("siteUrl", "Site URL", "Used in Discord links.")}
							{input(
								"fastDlBaseUrl",
								"FastDL base URL",
								"<base>/<map>.bsp.bz2"
							)}
							{input(
								"seedRoleId",
								"Seed role id",
								"Discord role pinged on seed requests."
							)}
							{WEBHOOKS.map(([key, label]) =>
								input(
									key,
									label,
									"Stored server-side only; shown truncated. Paste a full URL to replace."
								)
							)}
							<Button
								busy={save.isPending}
								disabled={Object.keys(patch).length === 0}
								type="submit"
							>
								Save
							</Button>
						</FieldGroup>
					</form>
				</CardContent>
			</Card>
			<AutoSeedForm queryKey={KEY} rules={data.autoSeed} />
			<PlayerAlertForm above={data.playerAlertAbove} queryKey={KEY} />
			<ReferralClaimForm days={data.referralClaimDays} queryKey={KEY} />
			<WeeklyDropsForm goal={data.weeklyDrops} queryKey={KEY} />
			<WelcomeBoostForm queryKey={KEY} rules={data.welcomeBoost} />
		</div>
	);
}
