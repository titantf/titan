"use client";

import type { DesignerKind } from "@hype/contracts/workshop-designer";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { GemIcon, TriangleAlertIcon } from "lucide-react";
import { type RefObject, useId, useRef, useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { PictureField } from "@/components/core/picture-field";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { moveFocus } from "@/lib/a11y";
import type { KeptAttempt } from "@/lib/kept-attempt";
import { mediaUploadStatusQuery } from "@/lib/media-upload";
import { TagsInput } from "../client";
import {
	DEFAULT_PLACEMENT_DRAFT,
	DestinationPicker,
	destinationsQuery,
	type PlacementDraft,
	placementOfDraft,
} from "../destination-picker";
import {
	descriptionProblem,
	SUBMISSION_LIMITS,
} from "../submission-form-state";
import { designDraftKey } from "./design-draft";
import { type DesignState, EDITOR_ID, itemNameOf } from "./designer-state";
import { DrawnPicture, type DrawnPictureHandle } from "./drawn-picture";
import type { SoundHandle } from "./sound-editor";
import { type SubmitStage, useDesignSubmit } from "./use-design-submit";

/** Gems a player must hold to submit (checked by the server, never spent). */
const GEMS_REQUIRED = 10;

const STAGE_LABEL: Record<Exclude<SubmitStage, "idle">, string> = {
	cut: "Cutting the sound",
	picture: "Making the card picture",
	submit: "Submitting",
	upload: "Uploading the sound",
};

/**
 * The last step: what the workshop page of the item says, then submit. For
 * a sound, the cut is uploaded as part of submitting.
 */
export function SubmitStep({
	description,
	hasSound,
	kind,
	onDescription,
	onSubmitted,
	problem,
	sound,
	state,
}: {
	/** Kept by the page: "Write it for me" fills it too. */
	description: string;
	/** A sound file is loaded (sound kinds). */
	hasSound: boolean;
	kind: DesignerKind;
	onDescription: (text: string) => void;
	/** It is sent: the page need not keep the design any more. */
	onSubmitted: () => void;
	/** What is still missing in the design, or null. */
	problem: string | null;
	sound: RefObject<SoundHandle | null>;
	state: DesignState;
}) {
	const { data: me, isLoading } = useMe();
	const ids = { description: useId(), thumb: useId(), title: useId() };
	const [title, setTitle] = useState("");
	const [tags, setTags] = useState<string[]>([]);
	const [thumbnail, setThumbnail] = useState("");
	// Where it goes when accepted and its price there (#1352).
	const [placement, setPlacement] = useState<PlacementDraft>(
		DEFAULT_PLACEMENT_DRAFT
	);
	// Kept too, so submitting again after a refresh is the same submission.
	const [sent, setSent] = useState<KeptAttempt | null>(null);
	const clearDraft = useKeptDraft(
		designDraftKey(me?.user.id, "submit"),
		{ placement, sent, tags, thumbnail, title },
		(kept) => {
			setPlacement(kept.placement);
			setSent(kept.sent);
			setTags(kept.tags);
			setThumbnail(kept.thumbnail);
			setTitle(kept.title);
		}
	);
	const destinations = useQuery(destinationsQuery).data?.destinations;
	const drawn = useRef<DrawnPictureHandle | null>(null);
	// The drawn picture is uploaded like any other, so only where uploads work.
	const canDraw = useQuery(mediaUploadStatusQuery).data?.enabled === true;
	const [tried, setTried] = useState(false);
	const errors = useFormErrors();
	const itemName = itemNameOf(state, kind);

	const { pending, stage, submit } = useDesignSubmit({
		drawn,
		kind,
		onSending: setSent,
		onSubmitted: () => {
			clearDraft();
			onSubmitted();
		},
		sent,
		sound,
		state,
	});

	if (isLoading) {
		return <Skeleton className="h-64 w-full rounded-xl" />;
	}
	if (!me) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint p-4">
				<div className="space-y-1">
					<p className="font-medium text-sm">Sign in to submit</p>
					<p className="max-w-prose text-muted-foreground text-sm">
						You can design and download without an account. Submitting to the
						workshop needs your Steam sign-in.
					</p>
				</div>
				<SteamSignInButton label="Sign in with Steam" size="default" />
			</div>
		);
	}
	const gems = me.balances.gems ?? 0;
	if (gems < GEMS_REQUIRED) {
		return (
			<div className="flex flex-col items-center gap-2 rounded-xl bg-tint px-4 py-8 text-center">
				<GemIcon aria-hidden className="size-8 text-muted-foreground" />
				<p className="font-medium">No Gems</p>
				<p className="text-muted-foreground text-sm">
					You need <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" /> to
					submit a workshop item.
				</p>
				<p className="text-muted-foreground text-xs">
					You have <CurrencyAmount amount={gems} currency="gems" />. The gems
					are not spent: you only need to hold them. You can still download what
					you made.
				</p>
			</div>
		);
	}

	return (
		<form
			className="grid gap-5"
			noValidate
			onSubmit={errors.onSubmit(
				() => {
					setTried(true);
					if (problem) {
						moveFocus(`#${EDITOR_ID}`);
						return;
					}
					submit({
						description,
						placement: destinations
							? placementOfDraft(placement, destinations)
							: undefined,
						tags,
						thumbnail,
						title,
					});
				},
				() => ({ [ids.description]: descriptionProblem(description) })
			)}
		>
			<div className="grid gap-5 lg:grid-cols-2">
				<div className="grid content-start gap-5">
					<div className="grid gap-2">
						<Label htmlFor={ids.title}>Title</Label>
						<Input
							id={ids.title}
							maxLength={SUBMISSION_LIMITS.title}
							onChange={(event) => setTitle(event.target.value)}
							placeholder={itemName || "What is it called?"}
							value={title}
						/>
						<p className="text-muted-foreground text-xs">
							Left empty, the item's name is used.
						</p>
					</div>
					<div className="grid gap-2">
						<Label htmlFor={ids.thumb}>Thumbnail</Label>
						<PictureField
							id={ids.thumb}
							onChange={(address) => {
								setThumbnail(address);
								errors.clear(ids.thumb);
							}}
							value={thumbnail}
							{...errors.invalid(ids.thumb)}
						/>
						{errors.error(ids.thumb)}
						<p className="text-muted-foreground text-xs">
							Optional. A square picture, ideally 200×200.
						</p>
						{canDraw && !thumbnail.trim() ? (
							<DrawnPicture
								handle={drawn}
								hasSound={hasSound}
								kind={kind}
								sound={sound}
								state={state}
							/>
						) : null}
					</div>
					<div className="grid gap-2">
						<span className="font-medium text-sm">Tags</span>
						<TagsInput onChange={setTags} value={tags} />
					</div>
				</div>
				<div className="grid content-start gap-2">
					<span className="font-medium text-sm">Description</span>
					<MarkdownEditor
						aria-label="Description"
						describedBy={errors.invalid(ids.description)["aria-describedby"]}
						id={ids.description}
						maxLength={SUBMISSION_LIMITS.description}
						onChange={(text) => {
							onDescription(text);
							errors.clear(ids.description);
						}}
						value={description}
					/>
					{errors.error(ids.description)}
				</div>
			</div>
			<div className="grid gap-2">
				<DestinationPicker onChange={setPlacement} value={placement} />
				<p className="text-muted-foreground text-xs">
					Accepted items go there by themselves, once any files they need are in
					the game. Moderators may change the destination or price before
					accepting.
				</p>
			</div>

			<div className="flex flex-col items-end gap-2">
				{tried && problem ? (
					<p
						className="flex items-center gap-1.5 text-destructive text-sm"
						role="alert"
					>
						<TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
						Finish the design first. {problem}
					</p>
				) : null}
				<p className="text-muted-foreground text-xs" role="status">
					{stage === "idle" ? (
						<>
							You need <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" />{" "}
							to submit. They are not spent.
						</>
					) : (
						`${STAGE_LABEL[stage]}…`
					)}
				</p>
				<Button busy={pending} type="submit">
					Submit <CurrencyAmount amount={GEMS_REQUIRED} currency="gems" /> /{" "}
					<CurrencyAmount amount={gems} currency="gems" />
				</Button>
			</div>
		</form>
	);
}
