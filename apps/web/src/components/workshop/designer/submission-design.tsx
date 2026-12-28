"use client";

import { hasRole } from "@hype/auth/role-rank";
import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	type DesignerKind,
	designerKind,
	designFunction,
	gameSoundFile,
	isSoundKind,
	isTextKind,
	isTitleKind,
	loopSeconds,
} from "@hype/contracts/workshop-designer";
import type { WorkshopDesignView } from "@hype/contracts/workshop-designs";
import {
	TAG_ITEM_PREFIX,
	tagItemName,
	tagPlainText,
} from "@hype/contracts/workshop-tags";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { CopyButton } from "@/components/core/copy-button";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";

import { placementQuery } from "../destination-picker";
import { publishQuery } from "../publish-query";
import type { WorkshopDetail } from "../types";
import { DesignPreview } from "./design-preview";
import { artColorOf, isSiteKind } from "./designer-state";
import { DesignItemCard } from "./item-card";

// Only sound submissions play audio, so the player (waveform, WAV reading)
// loads as its own chunk.
const AudioBlock = dynamic(() =>
	import("./audio-block").then((m) => m.AudioBlock)
);

const HEADING = "font-display font-extrabold text-lg uppercase leading-tight";

function Row({
	copy,
	label,
	value,
}: {
	copy?: boolean;
	label: string;
	value: ReactNode;
}) {
	return (
		<div className="flex items-start justify-between gap-2">
			<div className="min-w-0">
				<dt className="text-muted-foreground text-xs">{label}</dt>
				<dd className="break-all text-sm">{value}</dd>
			</div>
			{copy && typeof value === "string" ? (
				<CopyButton label={`Copy ${label.toLowerCase()}`} value={value} />
			) : null}
		</div>
	);
}

/** What stands over the item: how a player gets to know it. */
function headingOf(kind: DesignerKind): string {
	if (isSiteKind(kind)) {
		return "On the website";
	}
	return isSoundKind(kind) ? "Listen" : "As the game shows it";
}

/** The store item's name: a Name Tag is named by its text (titles already are). */
const storeItemName = (
	design: WorkshopDesignView,
	kind: DesignerKind,
	itemName: string
): string =>
	kind.needs === "tag"
		? `${TAG_ITEM_PREFIX}${tagItemName(design.tagText, design.tagAfterName)}`
		: itemName;

/**
 * What is left to do by hand for an accepted item: null for nothing, or while
 * that is not known. Accepting makes the store item (#1352) and the publish
 * job makes a sound's file (#679), so only an older item has work left (#4234).
 */
function useByHand(
	submissionId: string,
	result: string,
	sound: boolean
): { made: boolean } | null {
	const placement = useQuery(placementQuery(submissionId, result));
	const publish = useQuery({
		...publishQuery(submissionId, result),
		enabled: sound,
	});
	if (placement.isPending) {
		return null;
	}
	const made = Boolean(placement.data?.itemId);
	const left = sound ? publish.data?.exists === false : !made;
	return left ? { made } : null;
}

/**
 * What staff do by hand for an accepted item from before that was automatic:
 * the store item's values, and for a sound the file to make and where it goes.
 */
function ForTheGame({
	design,
	itemName,
	kind,
	result,
	submissionId,
}: {
	design: WorkshopDesignView;
	itemName: string;
	kind: DesignerKind;
	result: string;
	submissionId: string;
}) {
	const byHand = useByHand(submissionId, result, isSoundKind(kind));
	const fn = designFunction(kind, {
		color: design.color,
		durationMs: design.audio?.durationMs,
		dyeBlu: design.dyeBlu,
		dyeRed: design.dyeRed,
		gradient: design.gradient,
		look: design.look,
		soundName: design.soundName,
		text: design.tagText,
	});
	const file = isSoundKind(kind) ? gameSoundFile(kind, design.soundName) : null;
	if (!byHand) {
		return null;
	}
	const { made } = byHand;
	return (
		<section className="space-y-3 rounded-xl bg-success/10 p-4">
			<div className="space-y-1">
				<h3 className={HEADING}>For the game</h3>
				<p className="text-sm">
					{file
						? `Accepted. Add it to the game by hand: convert the sound and put it in the content pack${made ? ". Its store item is made." : ", then create the store item."}`
						: "Accepted. Create the store item by hand with these values."}
				</p>
			</div>
			<dl className="grid gap-3 sm:grid-cols-2">
				{file ? (
					<>
						<Row copy label="File name" value={file.fileName} />
						<Row copy label="Folder in the content pack" value={file.folder} />
						<Row
							label="Format"
							value="MP3, 44.1 kHz or 22.05 kHz (TF2 plays a 48 kHz file as silence)"
						/>
					</>
				) : null}
				{made ? null : (
					<>
						<Row label="Store item type" value={itemTypeName(kind.itemType)} />
						<Row
							copy
							label="Store item name"
							value={storeItemName(design, kind, itemName)}
						/>
						<Row copy label="Store item function" value={fn} />
					</>
				)}
				{kind.loop && design.audio && !made ? (
					<Row
						label="Loop seconds (in the function)"
						value={loopSeconds(design.audio.durationMs)}
					/>
				) : null}
			</dl>
			{file ? (
				<p className="text-muted-foreground text-xs">
					Download the WAV above, convert it to MP3 at the same sample rate, and
					keep the name exactly: the item's function is the file name without
					".mp3".
				</p>
			) : null}
			{isTextKind(kind) ? (
				<p className="text-muted-foreground text-xs">
					The function is in the game's format for a {kind.label}: the colour, a
					|, then the text.
				</p>
			) : null}
		</section>
	);
}

/**
 * The designed item of a submission: its card, the chat preview (text and
 * colour kinds) or the sound's player (sound kinds), and for staff what to
 * do once it is accepted. Renders nothing for submissions made elsewhere.
 */
export function SubmissionDesign({
	detail,
	onChanged,
}: {
	detail: WorkshopDetail;
	onChanged: () => void;
}) {
	const { data: me } = useMe();
	const { design, submission } = detail;
	if (!design) {
		return null;
	}
	const kind = designerKind(design.kind);
	const sound = isSoundKind(kind);
	const name =
		kind.needs === "tag" || isTitleKind(kind)
			? tagPlainText(design.tagText)
			: submission.itemName;
	const staff = hasRole(roleOf(me), "mod");
	return (
		<section className="space-y-4">
			<h2 className={HEADING}>{headingOf(kind)}</h2>
			<div className="grid items-start gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
				<DesignItemCard
					artColor={artColorOf(kind, design)}
					className="max-w-44"
					kind={kind}
					look={design.look}
					name={name}
					picture={design.picture}
					quality={submission.itemRarity || "Common"}
					text={design.tagText}
				/>
				<div className="min-w-0 space-y-3">
					{design.audio ? (
						<AudioBlock audio={design.audio} onChanged={onChanged} />
					) : null}
					{sound && !design.audio ? (
						<p className="rounded-xl bg-tint px-3 py-4 text-sm">
							This submission has no sound attached.
						</p>
					) : null}
					<DesignPreview
						kind={kind}
						playerName={submission.author.name}
						values={design}
					/>
				</div>
			</div>
			{staff && submission.result === "accepted" ? (
				<ForTheGame
					design={design}
					itemName={submission.itemName}
					kind={kind}
					result={submission.result}
					submissionId={submission.id}
				/>
			) : null}
		</section>
	);
}
