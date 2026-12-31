"use client";

// Saving a draft to the titan.tf account (#919), under the draft picker. A
// new draft is saved as it stands; one of the player's own saved missions is
// saved over; someone else's, opened from a share link or Public, is saved
// as the player's own copy with any changes on top. Signed out, Save leads to
// Steam sign-in and back to this mission. A saved one has a share link, and
// goes to staff for the game servers from ./submit-review.

import {
	VISIBILITIES,
	type Visibility,
} from "@hype/contracts/tf2-creations/index";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { LinkIcon, SaveIcon } from "lucide-react";
import { useState } from "react";

import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { OwnerChip } from "@/components/tf2/loadouts/owner-chip";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import {
	type MissionDetail,
	missionErrorText,
	missionHref,
	missionPayload,
	saveProblem,
	useRefreshMissions,
} from "./mission-account";
import {
	type Draft,
	type DraftRemote,
	hasUnsavedChanges,
} from "./mission-drafts";
import { SAVED_TEXT, saveDraft } from "./mission-save";
import { VISIBILITY_NAMES } from "./missions-dialog";
import { SubmitReview } from "./submit-review";
import { TOUCH_PICK, TOUCH_ROW } from "./touch";

const VISIBILITY_OPTIONS = VISIBILITIES.map((id) => ({
	label: VISIBILITY_NAMES[id],
	value: id,
}));

const isVisibility = (value: string): value is Visibility =>
	(VISIBILITIES as readonly string[]).includes(value);

interface SaveRequest {
	draft: Draft;
	startedAt: number;
	viewerId: string;
	visibility: Visibility;
}

function saveLabel(remote: DraftRemote | undefined, mine: boolean): string {
	if (!remote) {
		return "Save";
	}
	return mine ? "Save changes" : "Save a copy";
}

async function copyLink(remote: DraftRemote) {
	const url = new URL(missionHref(remote.slug), window.location.origin);
	try {
		await navigator.clipboard.writeText(url.toString());
	} catch {
		toast.error("Your browser didn't let the link be copied.");
		return;
	}
	if (remote.visibility === "private") {
		toast.info(
			"Link copied. Only you can open it: pick Anyone with the link and save to share it."
		);
	} else {
		toast.success("Link copied.");
	}
}

function SaveStatus({ draft, mine }: { draft: Draft; mine: boolean }) {
	const { remote } = draft;
	if (!remote) {
		return null;
	}
	if (!mine) {
		return (
			<div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-muted/50 px-3 py-2 text-sm">
				{remote.owner.name === null ? null : (
					<span className="text-muted-foreground">Made by</span>
				)}
				<OwnerChip owner={remote.owner} />
				<span className="text-muted-foreground">
					Your changes stay in this draft until you save a copy.
				</span>
			</div>
		);
	}
	return (
		<p className="text-muted-foreground text-xs">
			{hasUnsavedChanges(draft)
				? "Changes since your last save are only in this browser."
				: "Saved to your account."}
		</p>
	);
}

export function AccountBar({
	draft,
	onSaved,
}: {
	draft: Draft;
	/** The draft is now this saved mission, as of `startedAt`. */
	onSaved: (draftId: string, detail: MissionDetail, startedAt: number) => void;
}) {
	const { data: me } = useMe();
	const refresh = useRefreshMissions();
	const { remote } = draft;
	const mine = Boolean(remote && me && remote.owner.id === me.user.id);
	const [picked, setPicked] = useState<Visibility | null>(null);
	const visibility = picked ?? (mine ? remote?.visibility : null) ?? "private";
	const save = useMutation({
		mutationFn: (request: SaveRequest) =>
			saveDraft({
				...request,
				// As of 0: the draft still has changes to save.
				onCopied: (copy) => onSaved(request.draft.id, copy, 0),
			}),
		onError: (error) => toast.error(missionErrorText(error)),
		onSuccess: ({ as, detail }, request) => {
			onSaved(request.draft.id, detail, request.startedAt);
			setPicked(null);
			toast.success(SAVED_TEXT[as]);
			refresh();
		},
	});

	const press = () => {
		if (!me) {
			return;
		}
		const problem = saveProblem(
			draft.mission.name.trim(),
			missionPayload(draft.mission)
		);
		if (problem) {
			toast.error(problem);
			return;
		}
		save.mutate({
			draft,
			startedAt: Date.now(),
			viewerId: me.user.id,
			visibility,
		});
	};

	const backTo = remote ? missionHref(remote.slug) : "/studio/missions";
	return (
		<div className="grid gap-2">
			<SaveStatus draft={draft} mine={mine} />
			<div className="flex flex-wrap items-center gap-2">
				{me ? (
					<>
						<div className="max-sm:min-w-40 max-sm:flex-1">
							<OptionSelect
								aria-label="Who can see this mission"
								className={cn(TOUCH_PICK, "sm:w-56")}
								disabled={save.isPending}
								onValueChange={(next) => {
									if (isVisibility(next)) {
										setPicked(next);
									}
								}}
								options={VISIBILITY_OPTIONS}
								value={visibility}
							/>
						</div>
						<Button busy={save.isPending} className={TOUCH_ROW} onClick={press}>
							{save.isPending ? <Spinner /> : <SaveIcon aria-hidden />}
							{saveLabel(remote, mine)}
						</Button>
					</>
				) : (
					<Button
						className={TOUCH_ROW}
						nativeButton={false}
						render={<a href={steamSignInUrl(backTo)} />}
					>
						<SteamIcon className="size-4" />
						Sign in to save
					</Button>
				)}
				{remote ? (
					<Button
						className={TOUCH_ROW}
						onClick={() => copyLink(remote)}
						variant="outline"
					>
						<LinkIcon data-icon="inline-start" />
						Copy link
					</Button>
				) : null}
			</div>
			{me ? (
				<SubmitReview
					draft={draft}
					mine={mine}
					onSaved={(draftId, detail, startedAt) => {
						onSaved(draftId, detail, startedAt);
						setPicked(null);
					}}
					viewerId={me.user.id}
					visibility={visibility}
				/>
			) : null}
		</div>
	);
}
