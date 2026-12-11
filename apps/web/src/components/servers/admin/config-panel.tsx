"use client";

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

interface Config {
	fastDlBaseUrl: string;
	mapRequestWebhookUrl: string;
	monthlyGoal: number;
	monthlyGoalCurrency: string;
	patchWebhookUrl: string;
	seedRoleId: string;
	seedWebhookUrl: string;
	siteUrl: string;
}

const KEY = ["servers", "admin", "config"] as const;
const WEBHOOKS = [
	["seedWebhookUrl", "Seed (looking for players) webhook"],
	["mapRequestWebhookUrl", "Map request webhook"],
	["patchWebhookUrl", "Patch announcement webhook"],
] as const;

/** Integration settings legacy hardcoded (webhooks, role ping, cost goal, FastDL). */
export function ConfigPanel() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<Config>("/api/servers/admin/config"),
		queryKey: KEY,
	});
	const [patch, setPatch] = useState<Partial<Record<keyof Config, string>>>({});
	const save = useMutation({
		mutationFn: () => {
			const body: Record<string, string | number> = { ...patch };
			if (patch.monthlyGoal !== undefined) {
				body.monthlyGoal = Number(patch.monthlyGoal);
			}
			return api.put("/api/servers/admin/config", body);
		},
		onError: (e) => toast.error(e instanceof ApiError ? e.message : "Error"),
		onSuccess: () => {
			toast.success("Saved");
			setPatch({});
			queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	if (error) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the configuration"
			/>
		);
	}
	if (!data) {
		return <Skeleton className="h-96 w-full max-w-2xl" />;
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
		<Card className="max-w-2xl">
			<CardContent>
				<form
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate();
					}}
				>
					<FieldGroup>
						{input("siteUrl", "Site URL", "Used in Discord links.")}
						{input("fastDlBaseUrl", "FastDL base URL", "<base>/<map>.bsp.bz2")}
						<div className="grid grid-cols-2 gap-3">
							{input("monthlyGoal", "Monthly cost goal")}
							{input("monthlyGoalCurrency", "Currency")}
						</div>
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
							disabled={save.isPending || Object.keys(patch).length === 0}
							type="submit"
						>
							Save
						</Button>
					</FieldGroup>
				</form>
			</CardContent>
		</Card>
	);
}
