"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { GameVersion } from "../types";

const KEY = ["servers", "admin", "version"] as const;
const NUMBERS = ["major", "minor", "revision", "build"] as const;

/** Legacy configure.php "Versioning" card (updates row id=1). */
export function VersionPanel() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<GameVersion>("/api/servers/admin/version"),
		queryKey: KEY,
	});
	const [form, setForm] = useState({
		build: "0",
		buildName: "",
		commit: "",
		major: "0",
		minor: "0",
		required: false,
		revision: "0",
	});
	const [announce, setAnnounce] = useState(false);
	useEffect(() => {
		if (data) {
			setForm({
				build: String(data.build),
				buildName: data.buildName,
				commit: data.commit,
				major: String(data.major),
				minor: String(data.minor),
				required: data.required,
				revision: String(data.revision),
			});
		}
	}, [data]);
	const save = useMutation({
		mutationFn: () =>
			api.put<GameVersion>("/api/servers/admin/version", {
				...form,
				announce,
				build: Number(form.build),
				major: Number(form.major),
				minor: Number(form.minor),
				revision: Number(form.revision),
			}),
		onError: (e) =>
			toast.error(e instanceof ApiError ? e.message : "Could not save"),
		onSuccess: (v) => {
			toast.success(`Saved version ${v.version}`);
			queryClient.setQueryData(KEY, v);
		},
	});
	if (error) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load the current version"
			/>
		);
	}
	if (!data) {
		// The form must not be saved before the current version has loaded.
		return <Skeleton className="h-80 w-full max-w-2xl" />;
	}
	return (
		<Card className="max-w-2xl">
			<CardHeader>
				<CardTitle className="text-sm">
					Versioning{" "}
					{data ? (
						<span className="font-mono font-normal text-muted-foreground text-xs">
							current {data.version}
							{data.updatedAt ? (
								<RelativeTime date={data.updatedAt} prefix=" · updated" />
							) : null}
						</span>
					) : null}
				</CardTitle>
			</CardHeader>
			<CardContent>
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate();
					}}
				>
					<div className="grid grid-cols-4 gap-3">
						{NUMBERS.map((key) => (
							<Field key={key}>
								<FieldLabel className="capitalize" htmlFor={`v-${key}`}>
									{key}
								</FieldLabel>
								<Input
									className="font-mono"
									id={`v-${key}`}
									inputMode="numeric"
									onChange={(e) =>
										setForm((f) => ({
											...f,
											[key]: e.target.value.replace(/\D/gu, ""),
										}))
									}
									value={form[key]}
								/>
							</Field>
						))}
					</div>
					<div className="grid gap-3 sm:grid-cols-2">
						<Field>
							<FieldLabel htmlFor="v-name">Build name</FieldLabel>
							<Input
								id="v-name"
								maxLength={64}
								onChange={(e) =>
									setForm((f) => ({ ...f, buildName: e.target.value }))
								}
								value={form.buildName}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="v-commit">Commit</FieldLabel>
							<Input
								className="font-mono"
								id="v-commit"
								maxLength={64}
								onChange={(e) =>
									setForm((f) => ({ ...f, commit: e.target.value }))
								}
								value={form.commit}
							/>
						</Field>
					</div>
					<Field orientation="horizontal">
						<Switch
							checked={form.required}
							id="v-required"
							onCheckedChange={(checked) =>
								setForm((f) => ({ ...f, required: checked }))
							}
						/>
						<FieldLabel htmlFor="v-required">
							{form.required ? "Force update" : "Optional update"}
						</FieldLabel>
					</Field>
					<Field orientation="horizontal">
						<Switch
							checked={announce}
							id="v-announce"
							onCheckedChange={setAnnounce}
						/>
						<FieldLabel htmlFor="v-announce">
							Announce "New Patch" on Discord
						</FieldLabel>
					</Field>
					<Button disabled={save.isPending} type="submit">
						Save
					</Button>
				</form>
			</CardContent>
		</Card>
	);
}
