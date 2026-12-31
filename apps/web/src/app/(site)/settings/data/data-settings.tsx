"use client";

import {
	ACCOUNT_DELETE_CONFIRM,
	type AccountBlocker,
	type AccountDataStatus,
	type AccountDeleteResult,
	type AccountExportLink,
	BLOCKER_TEXT,
	FRESH_SIGNIN_SECONDS,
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
import { useT } from "@/i18n/provider";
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

function SignInAgain({ text }: { text: string }) {
	const t = useT();
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 py-3">
			<p className="text-muted-foreground text-sm">{text}</p>
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(HERE)} />}
				size="sm"
				variant="outline"
			>
				{t("Sign in with Steam again")}
			</Button>
		</div>
	);
}

export function DataSettings() {
	const t = useT();
	const status = useQuery({
		queryFn: () => api.get<AccountDataStatus>("/api/core/account"),
		queryKey: KEY,
	});
	return (
		<QueryView
			data={status.data}
			error={status.error}
			errorTitle={t("Couldn't load your account data settings")}
			label={t("Loading your account data settings")}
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
	const t = useT();
	const queryClient = useQueryClient();
	const exportData = useMutation({
		mutationFn: () => api.post<AccountExportLink>("/api/core/account/export"),
		onError: (error) => {
			toast.error(errorMessage(error));
			if (needsSignIn(error)) {
				queryClient.invalidateQueries({ queryKey: KEY });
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
			description={t(
				"Download a JSON file of the data Titan holds about your account: your profile, settings, inventory, trades, posts and the rest. Secrets such as keys and tokens are left out."
			)}
			title={t("Export my data")}
		>
			{status.freshSignIn ? (
				<div className="flex flex-wrap items-center justify-between gap-3 py-3">
					<p className="text-muted-foreground text-sm">
						{t(
							"The file is made when you download it and is not stored. You can download it here until {minutes} minutes after you signed in. The download works only for you.",
							{ minutes: FRESH_SIGNIN_SECONDS / 60 }
						)}
					</p>
					<Button
						busy={exportData.isPending}
						disabled={isRunning(download)}
						onClick={() => exportData.mutate()}
						size="sm"
						variant="outline"
					>
						{t("Export my data")}
					</Button>
					{file ? (
						<DownloadStatus
							file={file}
							// Asks for the link again: a new one when it ended, and the
							// sign-in button when the sign-in is too old by now.
							onRetry={() => exportData.mutate()}
							waitingText={t("Collecting your data into one file")}
						/>
					) : null}
				</div>
			) : (
				<SignInAgain
					text={t(
						"To export your data, sign in with Steam again first. This keeps someone using a device you left signed in from doing it."
					)}
				/>
			)}
		</SettingsCard>
	);
}

function Blockers({
	blockers,
	title,
}: {
	blockers: AccountBlocker[];
	title: string;
}) {
	const t = useT();
	return (
		<div className="space-y-2 py-3">
			<p className="font-medium text-sm">{title}</p>
			<ul className="list-disc space-y-1 pl-5 text-muted-foreground text-sm">
				{blockers.map((b) => (
					<li key={b.code}>{t(BLOCKER_TEXT[b.code])}</li>
				))}
			</ul>
		</div>
	);
}

function DeleteCard({ status }: { status: AccountDataStatus }) {
	const t = useT();
	if (status.pending) {
		return (
			<PendingDeletion
				blockers={status.blockers}
				requestedAt={status.pending.requestedAt}
				runAfter={status.pending.runAfter}
				started={status.pending.started}
			/>
		);
	}
	return (
		<SettingsCard
			description={t(
				"Deleting your account removes your profile, inventory, coins, trades, messages and settings, and signs you out everywhere. It runs {days} days after you confirm, and you can cancel until then. Posts and items other players rely on stay, with your name removed. Payment and coin records, bans and the record of your welcome boost are kept. A record that the deletion happened is kept for {years} years. Once it has run it cannot be undone, and we tell you it is done by email (your verified address) and by Discord message (if linked).",
				{ days: status.waitDays, years: status.keepYears }
			)}
			title={t("Delete my account")}
		>
			{status.blockers.length > 0 ? (
				<Blockers
					blockers={status.blockers}
					title={t("Before you can delete your account:")}
				/>
			) : null}
			{status.blockers.length === 0 && !status.freshSignIn ? (
				<SignInAgain
					text={t(
						"To delete your account, sign in with Steam again first. This keeps someone using a device you left signed in from doing it."
					)}
				/>
			) : null}
			{status.blockers.length === 0 && status.freshSignIn ? (
				<DeleteForm waitDays={status.waitDays} />
			) : null}
		</SettingsCard>
	);
}

function DeleteForm({ waitDays }: { waitDays: number }) {
	const t = useT();
	const queryClient = useQueryClient();
	const [typed, setTyped] = useState("");
	const request = useMutation({
		mutationFn: () =>
			api.post<AccountDeleteResult>("/api/core/account/deletion", {
				confirm: ACCOUNT_DELETE_CONFIRM,
			}),
		onError: (error) => {
			toast.error(errorMessage(error));
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		onSuccess: (pending) => {
			setTyped("");
			toast.success(
				t("Your account will be deleted on {date}", {
					date: formatDate(pending.runAfter),
				})
			);
			queryClient.setQueryData<AccountDataStatus>(
				KEY,
				(old) => old && { ...old, pending }
			);
			queryClient.invalidateQueries({ queryKey: KEY });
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
				confirmLabel={t("Delete my account")}
				description={t(
					"Your account will be deleted in {days} days. Until then you can keep using Titan and cancel here at any time.",
					{ days: waitDays }
				)}
				destructive
				hold
				onConfirm={() => request.mutate()}
				title={t("Delete your account?")}
				trigger={
					<Button
						busy={request.isPending}
						disabled={!confirmed}
						size="sm"
						variant="destructive"
					/>
				}
			>
				{t("Delete my account")}
			</ConfirmDialog>
		</div>
	);
}

function PendingDeletion({
	blockers,
	requestedAt,
	runAfter,
	started,
}: {
	blockers: AccountBlocker[];
	requestedAt: string;
	runAfter: string;
	started: boolean;
}) {
	const t = useT();
	const queryClient = useQueryClient();
	const cancel = useMutation({
		mutationFn: () =>
			api.delete<{ cancelled: true }>("/api/core/account/deletion"),
		onError: (error) => {
			toast.error(errorMessage(error));
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		onSuccess: () => {
			toast.success(t("Deletion cancelled. Your account stays."));
			queryClient.setQueryData<AccountDataStatus>(
				KEY,
				(old) => old && { ...old, pending: null }
			);
			queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	return (
		<SettingsCard
			description={
				started
					? t(
							"Your account is being deleted. This can no longer be cancelled. We tell you when it is done."
						)
					: t(
							"You asked for your account to be deleted. Until it runs everything works as usual, and you can cancel here."
						)
			}
			title={t("Delete my account")}
		>
			<div className="flex flex-wrap items-center justify-between gap-3 py-3">
				<div className="space-y-0.5 text-sm">
					{started ? null : (
						<p className="font-medium">
							{t("Deletion scheduled for {date}", {
								date: formatDate(runAfter),
							})}
						</p>
					)}
					<p className="text-muted-foreground text-xs">
						{t("Requested {date}", { date: formatDate(requestedAt) })}
					</p>
				</div>
				{started ? null : (
					<Button
						busy={cancel.isPending}
						onClick={() => cancel.mutate()}
						size="sm"
						variant="outline"
					>
						{t("Cancel deletion")}
					</Button>
				)}
			</div>
			{/* The run is put off a day at a time while one of these is there. */}
			{started || blockers.length === 0 ? null : (
				<Blockers
					blockers={blockers}
					title={t("Your account is not deleted while this is open:")}
				/>
			)}
		</SettingsCard>
	);
}
