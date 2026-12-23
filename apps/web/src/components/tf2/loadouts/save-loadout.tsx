"use client";

// Saving the builder's loadout to the account. A new loadout is saved as it
// stands; one of the viewer's own, opened from My loadouts, is saved over;
// another player's is saved as a copy of the viewer's own (with any changes
// made since it was opened). Signed out, the button leads to Steam sign-in
// and back to this very loadout.

import type { Visibility } from "@hype/contracts/tf2-creations/index";
import type { ClassCatalog } from "@hype/tf-stage";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { SaveIcon } from "lucide-react";
import { useState } from "react";

import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { createLoadout, forkLoadout, updateLoadout } from "@/lib/tf2/loadouts";
import { toast } from "@/lib/toast";

import { type LoadoutLink, writeLoadout } from "../loadout-link";
import { loadoutErrorText } from "./loadout-errors";
import {
	type LoadoutPayload,
	loadoutPayload,
	openHref,
	payloadProblem,
	samePayload,
} from "./loadout-payload";
import { type LoadoutDetail, useRefreshLoadouts } from "./loadout-queries";
import { OwnerChip } from "./owner-chip";
import { SaveToggle } from "./save-toggle";
import type { OpenedLoadout } from "./use-opened-loadout";
import { VisibilitySelect } from "./visibility-select";

/** This loadout's own address, for the way back from Steam sign-in. */
export function loadoutHref(
	loadout: LoadoutLink,
	slug: string | undefined
): string {
	const base = slug ? openHref(slug) : "/loadout?tab=tf2";
	const [path, search = ""] = base.split("?");
	return `${path}?${writeLoadout(loadout, search)}`;
}

interface SaveRequest {
	name: string;
	payload: LoadoutPayload;
	visibility: Visibility;
}

/** Saves over the viewer's own, copies another player's, or makes a new one. */
async function saveLoadout(
	opened: OpenedLoadout,
	{ name, payload, visibility }: SaveRequest
): Promise<LoadoutDetail> {
	const { detail, mine } = opened;
	if (detail && mine) {
		return updateLoadout(detail.slug, { name, payload, visibility });
	}
	if (detail) {
		const copy = await forkLoadout(detail.slug, { name, visibility });
		// The copy starts as the original; what was changed since goes on top.
		return samePayload(copy.payload, payload)
			? copy
			: updateLoadout(copy.slug, { payload });
	}
	return createLoadout({ name, payload, visibility });
}

function saveWords(opened: OpenedLoadout): { done: string; label: string } {
	if (opened.detail && opened.mine) {
		return { done: "Changes saved.", label: "Save changes" };
	}
	if (opened.detail) {
		return { done: "Copy saved to My loadouts.", label: "Save a copy" };
	}
	return { done: "Saved to My loadouts.", label: "Save" };
}

export function SaveLoadout({
	catalog,
	loadout,
	onNameMissing,
	opened,
}: {
	/** Null while the item list loads: nothing can be saved yet. */
	catalog: ClassCatalog | null;
	loadout: LoadoutLink;
	/** The name field is empty: the builder points at it. */
	onNameMissing: () => void;
	opened: OpenedLoadout;
}) {
	const { data: me } = useMe();
	const refresh = useRefreshLoadouts();
	const [picked, setPicked] = useState<Visibility | null>(null);
	const own = opened.mine ? opened.detail?.visibility : undefined;
	const visibility = picked ?? own ?? "private";
	const words = saveWords(opened);
	const save = useMutation({
		mutationFn: (request: SaveRequest) => saveLoadout(opened, request),
		onError: (error) => toast.error(loadoutErrorText(error)),
		onSuccess: (saved) => {
			opened.adopt(saved);
			setPicked(null);
			toast.success(words.done);
			return refresh();
		},
	});

	if (!me) {
		return (
			<Button
				className="flex-1 sm:flex-none"
				nativeButton={false}
				render={
					<a href={steamSignInUrl(loadoutHref(loadout, opened.detail?.slug))} />
				}
			>
				<SteamIcon className="size-4" />
				Sign in to save
			</Button>
		);
	}

	const press = () => {
		if (!catalog) {
			return;
		}
		const name = loadout.name.trim();
		if (!name) {
			onNameMissing();
			return;
		}
		const payload = loadoutPayload(loadout, catalog);
		const problem = payloadProblem(payload);
		if (problem) {
			toast.error(`${problem}. Change it, then save again.`);
			return;
		}
		save.mutate({ name, payload, visibility });
	};

	// A row of its own on a phone: squeezed in next to Copy link, the select
	// and Save would shrink under the buttons beside them.
	return (
		<div
			className="flex flex-1 basis-full items-center gap-2 sm:flex-none sm:basis-auto"
			data-save-row=""
		>
			<VisibilitySelect
				className="h-8"
				disabled={save.isPending}
				label="Who can see this loadout"
				onPick={setPicked}
				value={visibility}
			/>
			<Button
				className="flex-1 sm:flex-none"
				disabled={!catalog || save.isPending}
				onClick={press}
			>
				{save.isPending ? <Spinner /> : <SaveIcon aria-hidden />}
				{words.label}
			</Button>
		</div>
	);
}

/** Under the builder's actions while another player's loadout is open: who
 * made it, and the bookmark that keeps it as it is. */
export function OpenedBy({
	loadout,
	opened,
}: {
	loadout: LoadoutLink;
	opened: OpenedLoadout;
}) {
	const { data: me } = useMe();
	const { detail, mine } = opened;
	if (!detail || mine) {
		return null;
	}
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/50 px-3 py-2">
			{detail.owner.name === null ? null : (
				<span className="text-muted-foreground text-sm">Made by</span>
			)}
			<OwnerChip owner={detail.owner} />
			<SaveToggle
				backTo={loadoutHref(loadout, detail.slug)}
				className="ml-auto"
				count={detail.saveCount}
				key={detail.slug}
				name={detail.name}
				saved={detail.savedByMe}
				slug={detail.slug}
				viewer={me ? "signed-in" : "signed-out"}
			/>
		</div>
	);
}
