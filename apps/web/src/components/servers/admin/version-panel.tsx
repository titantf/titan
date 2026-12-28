"use client";

import { RELEASES_URL } from "@hype/contracts/release-notes";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldLabel } from "@hype/ui/components/field";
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
const REPO = "titantf/titan";
const SHA_RE = /^[0-9a-f]{40}$/;
const TAG_RE = /^plugins-v[0-9.]+$/;

/**
 * The published plugin build (legacy configure.php "Versioning" card). The
 * build is the plugins-stable release, set by the API job
 * published-build-sync (titantf/titan#1044); staff only choose whether
 * servers must take it at once, and may announce it.
 */
export function VersionPanel() {
	const queryClient = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () => api.get<GameVersion>("/api/servers/admin/version"),
		queryKey: KEY,
	});
	const [required, setRequired] = useState(false);
	const [announce, setAnnounce] = useState(false);
	useEffect(() => {
		if (data) {
			setRequired(data.required);
		}
	}, [data]);
	const save = useMutation({
		mutationFn: (sent: { announce: boolean; required: boolean }) =>
			api.put<GameVersion & { announced: boolean }>(
				"/api/servers/admin/version",
				sent
			),
		onError: (e) =>
			toast.error(e instanceof ApiError ? e.message : "Could not save"),
		onSuccess: ({ announced, ...v }, sent) => {
			toast.success(
				`Build ${v.version} is ${v.required ? "required" : "optional"}`
			);
			if (sent.announce && !announced) {
				toast.error(
					"Discord did not get the New Patch message. Check the patch announcement webhook in the servers' settings."
				);
			}
			// One save, one message: the next save must not post it again.
			setAnnounce(false);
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
		return <Skeleton className="h-60 w-full" />;
	}
	const commit = data.commit.toLowerCase();
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-sm">
					Titan version{" "}
					<span className="font-mono font-normal text-muted-foreground text-xs">
						current {data.version}
						{data.updatedAt ? (
							<RelativeTime date={data.updatedAt} prefix=" · updated" />
						) : null}
					</span>
				</CardTitle>
			</CardHeader>
			<CardContent>
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate({ announce, required });
					}}
				>
					<dl className="grid gap-3 text-sm sm:grid-cols-3">
						<div>
							<dt className="text-muted-foreground text-xs">Build</dt>
							<dd className="font-mono">{data.version}</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">Release</dt>
							<dd className="font-mono">
								{TAG_RE.test(data.buildName) ? (
									<a
										className="hover:underline"
										href={`${RELEASES_URL}/tag/${data.buildName}`}
										rel="noopener"
										target="_blank"
									>
										{data.buildName}
									</a>
								) : (
									data.buildName || "none"
								)}
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">Commit</dt>
							<dd className="font-mono">
								{SHA_RE.test(commit) ? (
									<a
										className="hover:underline"
										href={`https://github.com/${REPO}/commit/${commit}`}
										rel="noopener"
										target="_blank"
									>
										{commit.slice(0, 12)}
									</a>
								) : (
									data.commit || "none"
								)}
							</dd>
						</div>
					</dl>
					<p className="text-muted-foreground text-xs">
						Follows the plugins-stable release by itself, within 5 minutes of
						each release and at each API deploy.
					</p>
					<Field orientation="horizontal">
						<Switch
							checked={required}
							id="v-required"
							onCheckedChange={setRequired}
						/>
						<FieldLabel htmlFor="v-required">
							{required ? "Force update" : "Optional update"}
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
					<Button busy={save.isPending} type="submit">
						Save
					</Button>
				</form>
			</CardContent>
		</Card>
	);
}
