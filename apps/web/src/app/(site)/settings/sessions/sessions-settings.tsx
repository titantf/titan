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
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Flag } from "@/components/core/flag";
import { SettingsCard } from "@/components/core/setting-controls";
import type { SessionItem } from "@/components/core/types";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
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

function DeviceIcon({ session }: { session: SessionItem }) {
	if (session.browser === "Steam MOTD") {
		return <Gamepad2Icon aria-label="In-game browser" className="size-4" />;
	}
	return session.mobile ? (
		<SmartphoneIcon aria-label="Mobile" className="size-4" />
	) : (
		<MonitorIcon aria-label="Desktop" className="size-4" />
	);
}

export function SessionsSettings() {
	const queryClient = useQueryClient();
	const router = useRouter();
	const list = useQuery({
		queryFn: () => api.get<SessionList>("/api/core/sessions"),
		queryKey: KEY,
	});
	const revoke = useMutation({
		mutationFn: (id: string) =>
			api.delete<{ current: boolean }>(`/api/core/sessions/${id}`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async (result) => {
			if (result.current) {
				router.push("/login");
				return;
			}
			toast.success("Session revoked");
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const revokeOthers = useMutation({
		mutationFn: () =>
			api.post<{ revoked: number }>("/api/core/sessions/revoke-others"),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async (result) => {
			toast.success(
				`Signed out of ${result.revoked} other device${result.revoked === 1 ? "" : "s"}`
			);
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const items = list.data?.items ?? [];
	return (
		<SettingsCard
			action={
				<ConfirmButton
					confirmLabel="Sign out others"
					description="Every device except this one will be signed out."
					destructive
					disabled={items.length <= 1 || revokeOthers.isPending}
					onConfirm={() => revokeOthers.mutate()}
					title="Clear sessions?"
				>
					Clear sessions
				</ConfirmButton>
			}
			description={`Devices signed in to your account. Ideally keep fewer than ${list.data?.recommendedMax ?? 5}. In-game browser sessions are revoked when you disconnect.`}
			title="Sessions"
		>
			<QueryView
				data={list.data}
				error={list.error}
				errorTitle="Couldn't load your sessions"
				label="Loading your sessions"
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
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState(false);
	const [name, setName] = useState(session.name);
	const rename = useMutation({
		mutationFn: () => api.patch(`/api/core/sessions/${session.id}`, { name }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			setEditing(false);
			toast.success("Device name saved");
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	return (
		<div className="flex flex-wrap items-center gap-3 py-3">
			<div className="text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-md border">
				<DeviceIcon session={session} />
			</div>
			<div className="min-w-0 flex-1 space-y-0.5">
				{editing ? (
					<form
						className="flex gap-1.5"
						onSubmit={(e) => {
							e.preventDefault();
							rename.mutate();
						}}
					>
						<Input
							aria-label="Device nickname"
							autoFocus
							className="h-7"
							maxLength={64}
							onChange={(e) => setName(e.target.value)}
							placeholder="Titanium Galaxy Sword 9"
							value={name}
						/>
						<Button
							aria-label="Save"
							disabled={rename.isPending}
							size="icon-sm"
							type="submit"
							variant="ghost"
						>
							<CheckIcon />
						</Button>
						<Button
							aria-label="Cancel"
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
					<div className="flex items-center gap-2 text-sm font-medium">
						<span className="truncate">
							{session.name || `${session.browser} on ${session.os}`}
						</span>
						{session.current ? (
							<Badge variant="secondary">Current</Badge>
						) : null}
					</div>
				)}
				<p className="text-muted-foreground truncate text-xs">
					{session.browser} on {session.os}
					{session.ip ? ` · ${session.ip}` : ""}
					{session.country ? (
						<>
							{" · "}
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
						aria-label="Rename device"
						onClick={() => setEditing(true)}
						size="icon-sm"
						variant="ghost"
					>
						<PencilIcon />
					</Button>
				)}
				<ConfirmButton
					confirmLabel="Revoke"
					description={
						session.current
							? "This is the device you are using now — you will be signed out."
							: "This device will be signed out."
					}
					destructive
					disabled={revoking}
					onConfirm={onRevoke}
					size="icon-sm"
					title="Revoke session?"
					variant="ghost"
				>
					<XIcon />
					<span className="sr-only">Revoke session</span>
				</ConfirmButton>
			</div>
		</div>
	);
}
