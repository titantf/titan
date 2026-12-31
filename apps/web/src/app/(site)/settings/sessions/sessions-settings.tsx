"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	CheckIcon,
	Gamepad2Icon,
	MonitorIcon,
	PencilIcon,
	SmartphoneIcon,
	XIcon,
} from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Flag } from "@/components/core/flag";
import { SettingsCard } from "@/components/core/setting-controls";
import type { SessionItem } from "@/components/core/types";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { changeRows } from "@/lib/instant-save";
import { leaveSignedOut } from "@/lib/leave-signed-out";
import { toast } from "@/lib/toast";

const KEY = ["core", "sessions"] as const;

interface SessionList {
	items: SessionItem[];
	recommendedMax: number;
}

const sampleSession = (
	n: number,
	browser: string,
	os: string,
	mobile: boolean
): SessionItem => ({
	browser,
	country: "GB",
	createdAt: "2026-11-02T18:30:00.000Z",
	current: n === 0,
	expiresAt: "2027-01-02T18:30:00.000Z",
	id: `sample-session-${n}`,
	ip: "203.0.113.24",
	lastActiveAt: "2026-12-09T21:10:00.000Z",
	mobile,
	name: "",
	os,
});

/** Layout only: three devices, as most accounts have. Never shown. */
const SAMPLE_SESSIONS: SessionList = {
	items: [
		sampleSession(0, "Chrome", "Windows", false),
		sampleSession(1, "Safari", "iOS", true),
		sampleSession(2, "Steam MOTD", "Windows", false),
	],
	recommendedMax: 5,
};

/** Shows a saved change to the list now, and reads the list again behind it. */
function useChangeSessions() {
	const queryClient = useQueryClient();
	return (change: (row: SessionItem) => SessionItem | null) => {
		queryClient.setQueryData<SessionList>(
			KEY,
			(old) =>
				old && changeRows<SessionItem, SessionList>(old, () => true, change)
		);
		queryClient.invalidateQueries({ queryKey: KEY });
	};
}

/** Says what failed and reads the list: a lost answer may have done it. */
function useFailedChange() {
	const queryClient = useQueryClient();
	return (error: unknown) => {
		toast.error(errorMessage(error));
		queryClient.invalidateQueries({ queryKey: KEY });
	};
}

function DeviceIcon({ session }: { session: SessionItem }) {
	const t = useT();
	if (session.browser === "Steam MOTD") {
		return (
			<Gamepad2Icon aria-label={t("In-game browser")} className="size-4" />
		);
	}
	return session.mobile ? (
		<SmartphoneIcon aria-label={t("Mobile")} className="size-4" />
	) : (
		<MonitorIcon aria-label={t("Desktop")} className="size-4" />
	);
}

export function SessionsSettings() {
	const t = useT();
	const change = useChangeSessions();
	const onFailed = useFailedChange();
	const list = useQuery({
		queryFn: () => api.get<SessionList>("/api/core/sessions"),
		queryKey: KEY,
	});
	const revoke = useMutation({
		mutationFn: (id: string) =>
			api.delete<{ current: boolean }>(`/api/core/sessions/${id}`),
		onError: onFailed,
		onSuccess: (result, id) => {
			if (result.current) {
				leaveSignedOut();
				return;
			}
			toast.success(t("Session revoked"));
			change((row) => (row.id === id ? null : row));
		},
	});
	const revokeOthers = useMutation({
		mutationFn: () =>
			api.post<{ revoked: number }>("/api/core/sessions/revoke-others"),
		onError: onFailed,
		onSuccess: (result) => {
			toast.success(
				result.revoked === 1
					? t("Signed out of {count} other device", { count: result.revoked })
					: t("Signed out of {count} other devices", { count: result.revoked })
			);
			change((row) => (row.current ? row : null));
		},
	});
	const items = list.data?.items ?? [];
	return (
		<SettingsCard
			action={
				<ConfirmButton
					busy={revokeOthers.isPending}
					confirmLabel={t("Sign out others")}
					description={t("Every device except this one will be signed out.")}
					destructive
					disabled={items.length <= 1}
					onConfirm={() => revokeOthers.mutate()}
					title={t("Clear sessions?")}
				>
					{t("Clear sessions")}
				</ConfirmButton>
			}
			description={t(
				"Devices signed in to your account. Ideally keep fewer than {count}. In-game browser sessions end after 2 hours.",
				{ count: list.data?.recommendedMax ?? 5 }
			)}
			title={t("Sessions")}
		>
			<QueryView
				data={list.data}
				error={list.error}
				errorTitle={t("Couldn't load your sessions")}
				label={t("Loading your sessions")}
				loading={list.isPending}
				onRetry={() => list.refetch()}
				sample={SAMPLE_SESSIONS}
			>
				{(page) => (
					<div className="divide-y">
						{page.items.map((s) => (
							<SessionRow
								key={s.id}
								onRevoke={() => revoke.mutate(s.id)}
								revoking={revoke.isPending && revoke.variables === s.id}
								session={s}
							/>
						))}
					</div>
				)}
			</QueryView>
		</SettingsCard>
	);
}

function SessionRow({
	session,
	onRevoke,
	revoking,
}: {
	session: SessionItem;
	onRevoke: () => void;
	revoking: boolean;
}) {
	const t = useT();
	const change = useChangeSessions();
	const onFailed = useFailedChange();
	const [editing, setEditing] = useState(false);
	const [name, setName] = useState(session.name);
	const rename = useMutation({
		mutationFn: (saved: string) =>
			api.patch<{ name: string }>(`/api/core/sessions/${session.id}`, {
				name: saved,
			}),
		onError: onFailed,
		onSuccess: (answer, saved) => {
			// A name typed while the save ran stays open, to be saved too.
			if (saved === name) {
				setEditing(false);
			}
			toast.success(t("Device name saved"));
			change((row) =>
				row.id === session.id ? { ...row, name: answer.name } : row
			);
		},
	});
	const device = t("{browser} on {os}", {
		browser: session.browser,
		os: session.os,
	});
	// The title already names the device, unless it has a nickname.
	const details = [session.name ? device : "", session.ip]
		.filter(Boolean)
		.join(" · ");
	return (
		<div className="flex flex-wrap items-center gap-3 py-3">
			<div className="flex size-8 shrink-0 items-center justify-center rounded-md border text-muted-foreground">
				<DeviceIcon session={session} />
			</div>
			<div className="min-w-0 flex-1 space-y-0.5">
				{editing ? (
					<form
						className="flex gap-1.5"
						onSubmit={(e) => {
							e.preventDefault();
							rename.mutate(name);
						}}
					>
						<Input
							aria-label={t("Device nickname")}
							autoFocus
							className="h-7"
							maxLength={64}
							onChange={(e) => setName(e.target.value)}
							placeholder="Titanium Galaxy Sword 9"
							value={name}
						/>
						<Button
							aria-label={t("Save")}
							busy={rename.isPending}
							size="icon-sm"
							type="submit"
							variant="ghost"
						>
							<CheckIcon />
						</Button>
						<Button
							aria-label={t("Cancel")}
							onClick={() => {
								setName(session.name);
								setEditing(false);
							}}
							size="icon-sm"
							type="button"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</form>
				) : (
					<div className="flex items-center gap-2 font-medium text-sm">
						<span className="min-w-0 break-words">
							{session.name || device}
						</span>
						{session.current ? (
							<Badge variant="secondary">{t("Current")}</Badge>
						) : null}
					</div>
				)}
				<p className="break-words text-muted-foreground text-xs">
					{details}
					{session.country ? (
						<>
							{details ? " · " : null}
							<Flag className="mr-1" code={session.country} />
							{session.country}
						</>
					) : null}
				</p>
				<p className="text-muted-foreground text-xs">
					Signed in <RelativeTime date={session.createdAt} /> · active{" "}
					<RelativeTime date={session.lastActiveAt} /> · expires{" "}
					{formatDate(session.expiresAt)}
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-1">
				{editing ? null : (
					<Button
						aria-label={t("Rename device")}
						onClick={() => {
							// It may have a new name since: from another tab or device.
							setName(session.name);
							setEditing(true);
						}}
						size="icon-sm"
						variant="ghost"
					>
						<PencilIcon />
					</Button>
				)}
				<ConfirmButton
					confirmLabel={t("Revoke")}
					description={
						session.current
							? t(
									"This is the device you are using now. You will be signed out."
								)
							: t("This device will be signed out.")
					}
					destructive
					disabled={revoking}
					onConfirm={onRevoke}
					size="icon-sm"
					title={t("Revoke session?")}
					variant="ghost"
				>
					<XIcon />
					<span className="sr-only">{t("Revoke session")}</span>
				</ConfirmButton>
			</div>
		</div>
	);
}
