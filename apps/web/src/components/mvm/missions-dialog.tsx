"use client";

// The Missions dialog of the Mission Maker (#919): the player's saved
// missions, everyone's public ones and Valve's own (#1436). Open puts one in
// a draft to edit; the player's own can be deleted from the account here. On a
// phone it is a bottom drawer, like every dialog of the site.

import type { Visibility } from "@hype/contracts/tf2-creations/index";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Spinner } from "@hype/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { OwnerChip } from "@/components/tf2/loadouts/owner-chip";
import type { Mission } from "@/lib/mvm/mission";
import { deleteMission, getMission } from "@/lib/tf2/missions";
import { toast } from "@/lib/toast";

import {
	type MissionDetail,
	type MissionSummary,
	missionErrorText,
	pageItems,
	useMyMissions,
	usePublicMissions,
	useRefreshMissions,
} from "./mission-account";
import { RafmodMark } from "./options/rafmod-mark";
import { PresetMissions, waveCount } from "./preset-missions";
import { TOUCH_ICON, TOUCH_ROW } from "./touch";

type Tab = "mine" | "public" | "valve";

export const VISIBILITY_NAMES: Readonly<Record<Visibility, string>> = {
	private: "Only me",
	public: "Everyone, in Public",
	unlisted: "Anyone with the link",
};

function MissionRow({
	mine,
	mission,
	onDeleted,
	onOpen,
	opening,
}: {
	mine: boolean;
	mission: MissionSummary;
	onDeleted: (slug: string) => void;
	onOpen: (slug: string) => void;
	opening: boolean;
}) {
	const refresh = useRefreshMissions();
	const remove = useMutation({
		mutationFn: () => deleteMission(mission.slug),
		onError: (error) => toast.error(missionErrorText(error)),
		onSuccess: () => {
			toast.success("Mission deleted from your account.");
			onDeleted(mission.slug);
			refresh();
		},
	});
	const facts = [
		mission.payload.map,
		waveCount(mission.payload.waves),
		mine ? VISIBILITY_NAMES[mission.visibility] : null,
	].filter(Boolean);
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-tint p-3">
			<div className="grid min-w-0 flex-1 gap-1">
				<p className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
					<span className="truncate">{mission.name}</span>
					{mission.payload.needsRafmod ? (
						<RafmodMark
							label="Needs Rafmod"
							tip="Needs Rafmod: only works on servers with that extension."
						/>
					) : null}
				</p>
				<p className="text-muted-foreground text-xs">{facts.join(" · ")}</p>
				{mine ? null : <OwnerChip owner={mission.owner} />}
			</div>
			<div className="flex items-center gap-1">
				<Button
					className={TOUCH_ROW}
					disabled={opening}
					onClick={() => onOpen(mission.slug)}
					size="sm"
				>
					{opening ? <Spinner /> : null}
					Open
				</Button>
				{mine ? (
					<ConfirmButton
						busy={remove.isPending || remove.isSuccess}
						className={TOUCH_ICON}
						confirmLabel="Delete mission"
						description="It goes from your account and its link stops working. If staff are still reviewing it, the review ends too. Drafts in this browser stay."
						destructive
						label={`Delete ${mission.name}`}
						onConfirm={() => remove.mutate()}
						size="icon-sm"
						title={`Delete ${mission.name}?`}
						variant="ghost"
					>
						<Trash2Icon />
					</ConfirmButton>
				) : null}
			</div>
		</li>
	);
}

function MissionList({
	empty,
	list,
	mine,
	onDeleted,
	onOpen,
	opening,
}: {
	empty: string;
	list: ReturnType<typeof useMyMissions>;
	mine: boolean;
	onDeleted: (slug: string) => void;
	onOpen: (slug: string) => void;
	/** The mission being fetched to open, if any. */
	opening?: string;
}) {
	if (list.isPending) {
		return (
			<p className="flex items-center gap-2 py-6 text-muted-foreground text-sm">
				<Spinner />
				Loading missions…
			</p>
		);
	}
	if (list.isLoadingError) {
		return (
			<div className="grid justify-items-start gap-2 py-4">
				<p className="text-destructive text-sm">
					{missionErrorText(list.error)}
				</p>
				<Button
					className={TOUCH_ROW}
					onClick={() => list.refetch()}
					size="sm"
					variant="outline"
				>
					Try again
				</Button>
			</div>
		);
	}
	const rows = pageItems(list.data);
	if (rows.length === 0) {
		return <p className="py-6 text-muted-foreground text-sm">{empty}</p>;
	}
	return (
		<div className="grid gap-3">
			<ul className="grid gap-2">
				{rows.map((mission) => (
					<MissionRow
						key={mission.slug}
						mine={mine}
						mission={mission}
						onDeleted={onDeleted}
						onOpen={onOpen}
						opening={opening === mission.slug}
					/>
				))}
			</ul>
			{list.hasNextPage ? (
				<Button
					className={cn("justify-self-center", TOUCH_ROW)}
					disabled={list.isFetchingNextPage}
					onClick={() => list.fetchNextPage()}
					size="sm"
					variant="outline"
				>
					{list.isFetchingNextPage ? <Spinner /> : null}
					Load more
				</Button>
			) : null}
		</div>
	);
}

export function MissionsDialog({
	onDeleted,
	onOpen,
	onOpenChange,
	onPreset,
	open,
	signedIn,
}: {
	/** A mission left the account: drafts made from it forget the link. */
	onDeleted: (slug: string) => void;
	onOpen: (detail: MissionDetail) => void;
	onOpenChange: (open: boolean) => void;
	/** One of Valve's was picked: a copy of it to edit. */
	onPreset: (mission: Mission) => void;
	open: boolean;
	signedIn: boolean;
}) {
	const [picked, setPicked] = useState<Tab | null>(null);
	const tab: Tab = picked ?? (signedIn ? "mine" : "public");
	const mine = useMyMissions(open && signedIn && tab === "mine");
	const everyone = usePublicMissions(open && tab === "public");
	const fetchOne = useMutation({
		mutationFn: getMission,
		onError: (error) => toast.error(missionErrorText(error)),
		onSuccess: (detail) => {
			onOpen(detail);
			onOpenChange(false);
		},
	});
	const opening = fetchOne.isPending ? fetchOne.variables : undefined;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-4 sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Missions</DialogTitle>
					<DialogDescription>
						Open a saved mission to edit it. Someone else's or Valve's opens as
						your draft; Save a copy keeps it in your missions.
					</DialogDescription>
				</DialogHeader>
				<Tabs onValueChange={(value) => setPicked(value as Tab)} value={tab}>
					<TabsList aria-label="Whose missions">
						{signedIn ? <TabsTrigger value="mine">Yours</TabsTrigger> : null}
						<TabsTrigger value="public">Public</TabsTrigger>
						<TabsTrigger value="valve">Valve</TabsTrigger>
					</TabsList>
				</Tabs>
				<div className="max-h-[60dvh] overflow-y-auto overscroll-contain">
					{tab === "mine" && signedIn ? (
						<MissionList
							empty="Nothing saved yet. Press Save on a draft to keep it in your account."
							list={mine}
							mine
							onDeleted={onDeleted}
							onOpen={(slug) => fetchOne.mutate(slug)}
							opening={opening}
						/>
					) : null}
					{tab === "public" ? (
						<MissionList
							empty="No public missions yet. Save one for Everyone to list it here."
							list={everyone}
							mine={false}
							onDeleted={onDeleted}
							onOpen={(slug) => fetchOne.mutate(slug)}
							opening={opening}
						/>
					) : null}
					{tab === "valve" ? (
						<PresetMissions
							onOpen={(mission) => {
								onOpenChange(false);
								onPreset(mission);
							}}
						/>
					) : null}
				</div>
			</DialogContent>
		</Dialog>
	);
}
