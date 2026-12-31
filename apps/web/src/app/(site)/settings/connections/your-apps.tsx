"use client";

import type {
	OauthApp,
	OauthAppCreate,
	OauthAppList,
	OauthAppSecret,
} from "@hype/contracts/oauth-apps";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { CopyButton } from "@/components/core/copy-button";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { useLeaveWarning } from "@/hooks/use-leave-warning";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { AppForm } from "./app-form";

const KEY = ["oauth-apps", "mine"] as const;
const PATH = "/api/oauth-apps";

/** Layout only: no registered app, like most accounts. Never shown. */
const SAMPLE: OauthAppList = { apps: [], max: 5 };

/** Reads the list again; nothing waits for it. */
const useRefresh = () => {
	const queryClient = useQueryClient();
	return () => {
		queryClient.invalidateQueries({ queryKey: KEY });
	};
};

/** Shows what the server just answered, before the list is read again. */
const useShow = () => {
	const queryClient = useQueryClient();
	return (change: (apps: OauthApp[]) => OauthApp[]) => {
		queryClient.setQueryData<OauthAppList>(
			KEY,
			(old) => old && { ...old, apps: change(old.apps) }
		);
	};
};

function Value({
	copy,
	label,
	value,
}: {
	copy: string;
	label: string;
	value: string;
}) {
	return (
		<div className="flex min-w-0 items-center gap-2 text-xs">
			<span className="shrink-0 text-muted-foreground">{label}</span>
			<code className="min-w-0 break-all">{value}</code>
			<CopyButton label={copy} value={value} />
		</div>
	);
}

/** The one time a secret is on the page: it is stored as a hash only. */
function NewSecret({
	onDone,
	secret,
}: {
	onDone: () => void;
	secret: OauthAppSecret;
}) {
	const t = useT();
	useLeaveWarning(true);
	return (
		<div className="my-3 space-y-2 rounded-lg bg-tint p-3" role="status">
			<p className="font-medium text-sm">
				{t("Save the client secret of {name} now", { name: secret.app.name })}
			</p>
			<p className="text-muted-foreground text-xs">
				{t(
					"You can't see it again. Keep it on your server, never in a web page or a public repository."
				)}
			</p>
			<Value
				copy={t("Copy the client id")}
				label={t("Client ID")}
				value={secret.app.clientId}
			/>
			<Value
				copy={t("Copy the client secret")}
				label={t("Client secret")}
				value={secret.clientSecret}
			/>
			<Button onClick={onDone} size="sm" variant="outline">
				{t("I saved it")}
			</Button>
		</div>
	);
}

function AppRow({
	app,
	onDeleted,
	onSecret,
}: {
	app: OauthApp;
	onDeleted: () => void;
	onSecret: (secret: OauthAppSecret) => void;
}) {
	const t = useT();
	const [editing, setEditing] = useState(false);
	const refresh = useRefresh();
	const show = useShow();
	const path = `${PATH}/${app.clientId}`;
	const save = useMutation({
		mutationFn: (input: OauthAppCreate) => api.patch<OauthApp>(path, input),
		onSettled: refresh,
		onSuccess: (saved) => {
			show((apps) =>
				apps.map((row) => (row.clientId === saved.clientId ? saved : row))
			);
			setEditing(false);
			toast.success(t("App saved"));
		},
	});
	const rotate = useMutation({
		mutationFn: () => api.post<OauthAppSecret>(`${path}/secret`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: onSecret,
	});
	const remove = useMutation({
		mutationFn: () => api.delete(path),
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: refresh,
		onSuccess: () => {
			show((apps) => apps.filter((row) => row.clientId !== app.clientId));
			onDeleted();
			toast.success(t("{name} deleted", { name: app.name }));
		},
	});
	if (editing) {
		return (
			<AppForm
				app={app}
				busy={save.isPending}
				error={save.isError ? errorMessage(save.error) : undefined}
				onCancel={() => setEditing(false)}
				onSubmit={(input) => save.mutate(input)}
			/>
		);
	}
	const sharing =
		app.players === 1
			? t("{count} player shares with it.", { count: app.players })
			: t("{count} players share with it.", { count: app.players });
	const status = app.disabled
		? t("Titan turned this app off. Nobody can sign in with it.")
		: sharing;
	return (
		<SettingRow
			badge={
				app.disabled ? <Badge variant="destructive">{t("Off")}</Badge> : null
			}
			description={
				<>
					<span className="block">{status}</span>
					<span className="flex min-w-0 items-center gap-1">
						<code className="min-w-0 break-all">{app.clientId}</code>
						<CopyButton label={t("Copy the client ID")} value={app.clientId} />
					</span>
				</>
			}
			label={<span className="min-w-0 break-words">{app.name}</span>}
		>
			<div className="flex flex-wrap gap-2">
				<Button
					onClick={() => {
						save.reset();
						setEditing(true);
					}}
					size="sm"
					variant="outline"
				>
					{t("Edit")}
				</Button>
				<ConfirmButton
					busy={rotate.isPending}
					confirmLabel={t("Make a new secret")}
					description={t(
						"The old secret and the app's tokens stop working at once. Sign-ins fail until your server uses the new one."
					)}
					onConfirm={() => rotate.mutate()}
					title={t("New secret for {name}?", { name: app.name })}
				>
					{t("New secret")}
				</ConfirmButton>
				<ConfirmButton
					busy={remove.isPending}
					confirmLabel={t("Delete app")}
					description={t(
						"Nobody can sign in with it any more and its tokens stop at once. You can't undo this."
					)}
					destructive
					onConfirm={() => remove.mutate()}
					title={t("Delete {name}?", { name: app.name })}
				>
					{t("Delete")}
				</ConfirmButton>
			</div>
		</SettingRow>
	);
}

/** The apps this player registered for Login with Titan and the API (#539). */
export function YourApps() {
	const t = useT();
	const [adding, setAdding] = useState(false);
	// Each stays until it is saved: a second one must not take the first away.
	const [secrets, setSecrets] = useState<OauthAppSecret[]>([]);
	const dropSecret = (clientId: string) =>
		setSecrets((old) => old.filter(({ app }) => app.clientId !== clientId));
	const addSecret = (made: OauthAppSecret) => {
		dropSecret(made.app.clientId);
		setSecrets((old) => [...old, made]);
	};
	const refresh = useRefresh();
	const show = useShow();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<OauthAppList>(PATH),
		queryKey: KEY,
	});
	const create = useMutation({
		mutationFn: (input: OauthAppCreate) =>
			api.post<OauthAppSecret>(PATH, input),
		onSettled: refresh,
		onSuccess: (made) => {
			show((apps) => [...apps, made.app]);
			setAdding(false);
			addSecret(made);
		},
	});
	const full = data !== undefined && data.apps.length >= data.max;
	return (
		<SettingsCard
			description={
				<>
					{t(
						"For developers: let players sign in to your site with Titan, and read the public API."
					)}{" "}
					<Link
						className="underline underline-offset-4"
						href={"/docs/api/login-with-titan" as Route}
					>
						{t("How it works")}
					</Link>
				</>
			}
			id="your-apps"
			title={t("Your apps")}
		>
			{secrets.map((secret) => (
				<NewSecret
					key={secret.app.clientId}
					onDone={() => dropSecret(secret.app.clientId)}
					secret={secret}
				/>
			))}
			<QueryView
				data={data}
				error={error}
				errorTitle={t("Couldn't load your apps")}
				label={t("Loading your apps")}
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{(value) => {
					if (value.apps.length > 0) {
						return (
							<div className="divide-y">
								{value.apps.map((app) => (
									<AppRow
										app={app}
										key={app.clientId}
										onDeleted={() => dropSecret(app.clientId)}
										onSecret={addSecret}
									/>
								))}
							</div>
						);
					}
					return adding ? null : (
						<p className="py-2 text-muted-foreground text-sm">
							{t("You have not registered an app.")}
						</p>
					);
				}}
			</QueryView>
			{adding ? (
				<AppForm
					busy={create.isPending}
					error={create.isError ? errorMessage(create.error) : undefined}
					onCancel={() => setAdding(false)}
					onSubmit={(input) => create.mutate(input)}
				/>
			) : null}
			{(data || isPending) && !adding ? (
				// There from the start, so the page does not grow when the apps load.
				<div className="flex flex-wrap items-center gap-2 pt-2">
					<Button
						disabled={full || !data}
						onClick={() => {
							create.reset();
							setAdding(true);
						}}
						size="sm"
						variant="outline"
					>
						{t("Register an app")}
					</Button>
					{full ? (
						<span className="text-muted-foreground text-xs">
							{t("You have {count} apps, the most one account can have.", {
								count: data?.max ?? 0,
							})}
						</span>
					) : null}
				</div>
			) : null}
		</SettingsCard>
	);
}
