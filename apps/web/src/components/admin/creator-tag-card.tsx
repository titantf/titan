"use client";

import type { AdminCreatorTag } from "@hype/contracts/creator";
import type { CreatorPlatform } from "@hype/contracts/creator-limits";
import {
	CREATOR_HANDLE_HINT,
	CREATOR_HANDLE_PATTERN,
	normalizeCreatorHandle,
} from "@hype/contracts/creator-limits";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QueryView } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { CreatorHandle, CreatorTagOrigin } from "./creator-tag-summary";
import { Panel, PanelTitle } from "./kit/surface";

const PLATFORMS: {
	label: string;
	placeholder: string;
	value: CreatorPlatform;
}[] = [
	{ label: "YouTube", placeholder: "@TheirChannel", value: "youtube" },
	{ label: "Twitch", placeholder: "their_twitch_name", value: "twitch" },
];

/** Layout only, never shown: a player with a YouTube tag set by staff. */
const SAMPLE_TAG: AdminCreatorTag = {
	steamId: "76561198000000000",
	tag: {
		setAt: "2026-11-02T18:30:00.000Z",
		setBy: { id: "staff", name: "Staff member" },
		source: "admin",
		twitch: "",
		youtube: "TitanClips",
	},
};

const tagKey = (userId: string) =>
	["admin", "user", userId, "creator"] as const;

function HandleRow({
	current,
	label,
	onSaved,
	placeholder,
	platform,
	userId,
}: {
	current: string;
	label: string;
	onSaved: (data: AdminCreatorTag) => void;
	placeholder: string;
	platform: CreatorPlatform;
	userId: string;
}) {
	const [value, setValue] = useState(current);
	const base = `/api/admin/users/${userId}/creator`;
	const save = useMutation({
		mutationFn: () =>
			api.patch<AdminCreatorTag>(base, { [platform]: value.trim() }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (data) => {
			toast.success(`${label} tag saved`);
			setValue(data.tag[platform]);
			onSaved(data);
		},
	});
	const clear = useMutation({
		mutationFn: () => api.delete<AdminCreatorTag>(`${base}/${platform}`),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (data) => {
			toast.success(`${label} tag cleared`);
			setValue("");
			onSaved(data);
		},
	});
	const busy = save.isPending || clear.isPending;
	const handle = normalizeCreatorHandle(value);
	const id = `creator-${platform}`;
	return (
		<form
			className="flex flex-wrap items-center gap-2"
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<label className="w-20 text-sm" htmlFor={id}>
				{label}
			</label>
			<Input
				autoComplete="off"
				className="max-w-xs"
				id={id}
				maxLength={129}
				onChange={(e) => setValue(e.target.value)}
				pattern={CREATOR_HANDLE_PATTERN}
				placeholder={placeholder}
				required
				title={CREATOR_HANDLE_HINT}
				value={value}
			/>
			<Button
				disabled={busy || handle === null || handle === current}
				size="sm"
				type="submit"
			>
				Save
			</Button>
			{current ? (
				<Button
					disabled={busy}
					onClick={() => clear.mutate()}
					size="sm"
					type="button"
					variant="outline"
				>
					Clear
				</Button>
			) : null}
		</form>
	);
}

/**
 * "Creator tag" card on the admin player page: the handles behind the
 * YouTuber / Twitch Streamer chat prefix. Admins (on players below them)
 * set or clear them; everyone else sees them read-only.
 */
export function CreatorTagCard({
	canEdit,
	userId,
}: {
	canEdit: boolean;
	userId: string;
}) {
	const client = useQueryClient();
	const { data, error, refetch } = useQuery({
		queryFn: () =>
			api.get<AdminCreatorTag>(`/api/admin/users/${userId}/creator`),
		queryKey: tagKey(userId),
	});
	const onSaved = (next: AdminCreatorTag) =>
		client.setQueryData(tagKey(userId), next);
	return (
		<Panel>
			<PanelTitle
				hint="YouTuber and Twitch Streamer chat tags on the game servers"
				title="Creator tag"
			/>
			<QueryView
				className="mt-4"
				data={data}
				error={error}
				errorTitle="Couldn't load the creator tag"
				label="Loading the creator tag"
				onRetry={() => refetch()}
				sample={SAMPLE_TAG}
			>
				{(tag) => (
					<div className="space-y-3">
						{tag.steamId ? null : (
							<p className="text-muted-foreground text-sm">
								No Steam account linked, so no creator tag can be set.
							</p>
						)}
						{tag.steamId && canEdit
							? PLATFORMS.map((p) => (
									<HandleRow
										current={tag.tag[p.value]}
										key={`${p.value}:${tag.tag[p.value]}`}
										label={p.label}
										onSaved={onSaved}
										placeholder={p.placeholder}
										platform={p.value}
										userId={userId}
									/>
								))
							: null}
						{tag.steamId && !canEdit
							? PLATFORMS.map((p) => (
									<div className="flex gap-2 text-sm" key={p.value}>
										<span className="w-20">{p.label}</span>
										<CreatorHandle value={tag.tag[p.value]} />
									</div>
								))
							: null}
						{tag.steamId ? <CreatorTagOrigin tag={tag.tag} /> : null}
					</div>
				)}
			</QueryView>
		</Panel>
	);
}
