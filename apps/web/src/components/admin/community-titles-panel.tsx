"use client";

import {
	COMMUNITY_TITLES,
	type PlayerCommunityTitle,
	type PlayerCommunityTitles,
} from "@hype/contracts/community-titles";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { PaintedText } from "@/components/paint/paint-swatch";
import { QueryView } from "@/components/site/query-state";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { CommunityTitleDialog } from "./community-title-dialog";
import { EmptyState, Panel, PanelTitle } from "./kit/surface";
import { formatDate } from "./shared";

/** Layout only, never shown. */
const SAMPLE: PlayerCommunityTitles = {
	titles: COMMUNITY_TITLES.map(({ color, name }) => ({
		itemId: name,
		look: color,
		name,
		since: null,
		title: name,
	})),
};

const titlesKey = (userId: string) =>
	["admin", "user", userId, "community-titles"] as const;

function TitleRow({
	canEdit,
	onSaved,
	row,
	userId,
	userName,
}: {
	canEdit: boolean;
	onSaved: (data: PlayerCommunityTitles) => void;
	row: PlayerCommunityTitle;
	userId: string;
	userName: string;
}) {
	const { look, name, since, title } = row;
	const path = `/api/admin/users/${userId}/community-titles/${title}`;
	const change = useMutation({
		mutationFn: (reason: string) =>
			since
				? api.delete<PlayerCommunityTitles>(path, { reason })
				: api.put<PlayerCommunityTitles>(path, { reason }),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (data) => {
			toast.success(since ? `${name} taken away` : `${name} given`);
			onSaved(data);
		},
	});
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
			<div className="min-w-0 flex-1 basis-52 text-sm">
				<p className="break-words font-semibold">
					<PaintedText spec={look}>{name}</PaintedText>
				</p>
				<p className="text-muted-foreground text-xs">
					{since ? `Held since ${formatDate(since)}` : "Not held"}
				</p>
			</div>
			{canEdit ? (
				<ReasonDialog
					confirmLabel={since ? "Take away" : "Give title"}
					description={
						since
							? "The title leaves their inventory and shows nowhere any more."
							: "The title goes to their inventory, where they can wear it. It is only a label: it gives no staff role and no permission."
					}
					destructive={Boolean(since)}
					onConfirm={(reason) => change.mutateAsync(reason)}
					title={
						since
							? `Take the title ${name} from ${userName}?`
							: `Give ${userName} the title ${name}?`
					}
					trigger={
						<Button
							aria-label={
								since ? `Take away the title ${name}` : `Give the title ${name}`
							}
							busy={change.isPending}
							size="sm"
							variant={since ? "ghost" : "outline"}
						/>
					}
				>
					{since ? "Take away" : "Give"}
				</ReasonDialog>
			) : null}
		</li>
	);
}

/**
 * "Community titles" card on the admin player page (#192): Community Manager,
 * Map Designer... and which ones the player holds. Root gives one, takes it
 * back and adds a title to the list, each with a reason; everyone else sees
 * them read-only. A title is a label and gives no permission.
 */
export function CommunityTitlesPanel({
	canEdit,
	userId,
	userName,
}: {
	canEdit: boolean;
	userId: string;
	userName: string;
}) {
	const client = useQueryClient();
	const [adding, setAdding] = useState(false);
	const { data, error, refetch } = useQuery({
		queryFn: () =>
			api.get<PlayerCommunityTitles>(
				`/api/admin/users/${userId}/community-titles`
			),
		queryKey: titlesKey(userId),
	});
	const onSaved = (next: PlayerCommunityTitles) =>
		client.setQueryData(titlesKey(userId), next);
	return (
		<Panel>
			<PanelTitle
				actions={
					canEdit ? (
						<Button onClick={() => setAdding(true)} size="sm" variant="outline">
							Add a title
						</Button>
					) : null
				}
				hint="A label on the profile and in chat. It gives no permission"
				title="Community titles"
			/>
			<QueryView
				className="mt-4"
				data={data}
				error={error}
				errorTitle="Couldn't load the community titles"
				label="Loading the community titles"
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{({ titles }) =>
					titles.length === 0 ? (
						<EmptyState className="py-8" title="No community titles yet" />
					) : (
						<ul className="divide-y divide-border">
							{titles.map((row) => (
								<TitleRow
									canEdit={canEdit}
									key={row.title}
									onSaved={onSaved}
									row={row}
									userId={userId}
									userName={userName}
								/>
							))}
						</ul>
					)
				}
			</QueryView>
			{adding ? (
				<CommunityTitleDialog
					onAdded={() => refetch()}
					onOpenChange={setAdding}
				/>
			) : null}
		</Panel>
	);
}
