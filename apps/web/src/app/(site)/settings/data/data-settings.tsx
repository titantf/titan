"use client";

import {
	ACCOUNT_DELETE_CONFIRM,
	type AccountDataStatus,
	type AccountDeleteResult,
	type AccountExportLink,
	BLOCKER_TEXT,
	EXPORT_LINK_MINUTES,
	EXPORT_WINDOW_MINUTES,
} from "@hype/contracts/account-data";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { DownloadStatus, useDownload } from "@/components/core/file-download";
import { SettingsCard } from "@/components/core/setting-controls";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { downloads, isRunning } from "@/lib/file-downloads";
import { formatDate } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

const KEY = ["core", "account-data"] as const;
const HERE = "/settings/data";

/** Layout only: what most accounts see. Never shown. */
const SAMPLE_STATUS: AccountDataStatus = {
	blockers: [],
	freshSignIn: true,
	keepYears: 5,
	pending: null,
	waitDays: 14,
};

const needsSignIn = (error: unknown) =>
	error instanceof ApiError && error.code === "REAUTH_REQUIRED";

function SignInAgain({ action }: { action: string }) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 py-3">
			<p className="text-muted-foreground text-sm">
				To {action}, sign in with Steam again first. This keeps someone using a
				device you left signed in from doing it.
			</p>
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(HERE)} />}
				size="sm"
				variant="outline"
			>
				Sign in with Steam again
			</Button>
		</div>
	);
}

export function DataSettings() {
	const status = useQuery({
		queryFn: () => api.get<AccountDataStatus>("/api/core/account"),
		queryKey: KEY,
	});
	return (
		<QueryView
			data={status.data}
			error={status.error}
			errorTitle="Couldn't load your account data settings"
			label="Loading your account data settings"
			loading={status.isPending}
			onRetry={() => status.refetch()}
			sample={SAMPLE_STATUS}
		>
			{(data) => (
				<div className="space-y-4">
					<ExportCard status={data} />
					<DeleteCard status={data} />
				</div>
			)}
		</QueryView>
	);
}

const exportFile = (link: AccountExportLink) => ({
	href: link.url,
	label: "titan-tf-data.json",
});

function ExportCard({ status }: { status: AccountDataStatus }) {
	const queryClient = useQueryClient();
	const exportData = useMutation({
		mutationFn: () => api.post<AccountExportLink>("/api/core/account/export"),
		onError: async (error) => {
			toast.error(errorMessage(error));
			if (needsSignIn(error)) {
				await queryClient.invalidateQueries({ queryKey: KEY });
			}
		},
		onSuccess: (link) => {
			downloads.start(exportFile(link));
		},
	});
	const file = exportData.data ? exportFile(exportData.data) : null;
	const download = useDownload(file?.href ?? "");
	return (
		<SettingsCard
			description="Download a JSON file of the data Titan holds about your account: your profile, settings, inventory, trades, posts and the rest. Secrets such as keys and tokens are left out."
			title="Export my data"
		>
			{status.freshSignIn ? (
				<div className="flex flex-wrap items-center justify-between gap-3 py-3">
					<p className="text-muted-foreground text-sm">
						The file is made when you download it and is not stored. You can
						export once every {EXPORT_WINDOW_MINUTES} minutes; the link works
						for {EXPORT_LINK_MINUTES} minutes and only for you.
					</p>
					<Button
						disabled={exportData.isPending || isRunning(download)}
						onClick={() => exportData.mutate()}
						size="sm"
						variant="outline"
					>
						Export my data
					</Button>
					{file ? (
						<DownloadStatus
							file={file}
							waitingText="Collecting your data into one file"
						/>
					) : null}
				</div>
			) : (
				<SignInAgain action="export your data" />
			)}
		</SettingsCard>
	);
}

function DeleteCard({ status }: { status: AccountDataStatus }) {
	if (status.pending) {
		return (
			<PendingDeletion
				requestedAt={status.pending.requestedAt}
				runAfter={status.pending.runAfter}
			/>
		);
	}
	return (
		<SettingsCard
			description={`Deleting your account removes your profile, inventory, coins, trades, messages and settings, and signs you out everywhere. It runs ${status.waitDays} days after you confirm, and you can cancel until then. Posts and items other players rely on stay, with your name removed. Payment and coin records and bans are kept. A record that the deletion happened is kept for ${status.keepYears} years. Once it has run it cannot be undone, and we tell you it is done by email (your verified address) and by Discord message (if linked).`}
			title="Delete my account"
		>
			{status.blockers.length > 0 ? (
				<div className="space-y-2 py-3">
					<p className="font-medium text-sm">
						Before you can delete your account:
					</p>
					<ul className="list-disc space-y-1 pl-5 text-muted-foreground text-sm">
						{status.blockers.map((b) => (
							<li key={b.code}>{BLOCKER_TEXT[b.code]}</li>
						))}
					</ul>
				</div>
			) : null}
			{status.blockers.length === 0 && !status.freshSignIn ? (
				<SignInAgain action="delete your account" />
			) : null}
			{status.blockers.length === 0 && status.freshSignIn ? (
				<DeleteForm waitDays={status.waitDays} />
			) : null}
		</SettingsCard>
	);
}

function DeleteForm({ waitDays }: { waitDays: number }) {
	const queryClient = useQueryClient();
	const [typed, setTyped] = useState("");
	const request = useMutation({
		mutationFn: () =>
			api.post<AccountDeleteResult>("/api/core/account/deletion", {
				confirm: ACCOUNT_DELETE_CONFIRM,
			}),
		onError: async (error) => {
			toast.error(errorMessage(error));
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
		onSuccess: async (result) => {
			setTyped("");
			toast.success(
				`Your account will be deleted on ${formatDate(result.runAfter)}`
			);
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const confirmed = typed.trim() === ACCOUNT_DELETE_CONFIRM;
	return (
		<div className="flex flex-wrap items-end gap-3 py-3">
			<label className="min-w-0 flex-1 space-y-1.5 text-sm" htmlFor="delete">
				<span>
					Type <span className="font-mono">{ACCOUNT_DELETE_CONFIRM}</span> to
					confirm
				</span>
				<Input
					autoComplete="off"
					id="delete"
					onChange={(e) => setTyped(e.target.value)}
					value={typed}
				/>
			</label>
			<ConfirmDialog
				confirmLabel="Delete my account"
				description={`Your account will be deleted in ${waitDays} days. Until then you can keep using Titan and cancel here at any time.`}
				destructive
				hold
				onConfirm={() => request.mutate()}
				title="Delete your account?"
				trigger={
					<Button
						disabled={!confirmed || request.isPending}
						size="sm"
						variant="destructive"
					/>
				}
			>
				Delete my account
			</ConfirmDialog>
		</div>
	);
}

function PendingDeletion({
	requestedAt,
	runAfter,
}: {
	requestedAt: string;
	runAfter: string;
}) {
	const queryClient = useQueryClient();
	const cancel = useMutation({
		mutationFn: () =>
			api.delete<{ cancelled: true }>("/api/core/account/deletion"),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("Deletion cancelled. Your account stays.");
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	return (
		<SettingsCard
			description="You asked for your account to be deleted. Until it runs everything works as usual, and you can cancel here."
			title="Delete my account"
		>
			<div className="flex flex-wrap items-center justify-between gap-3 py-3">
				<div className="space-y-0.5 text-sm">
					<p className="font-medium">
						Deletion scheduled for {formatDate(runAfter)}
					</p>
					<p className="text-muted-foreground text-xs">
						Requested {formatDate(requestedAt)}
					</p>
				</div>
				<Button
					disabled={cancel.isPending}
					onClick={() => cancel.mutate()}
					size="sm"
					variant="outline"
				>
					Cancel deletion
				</Button>
			</div>
		</SettingsCard>
	);
}
