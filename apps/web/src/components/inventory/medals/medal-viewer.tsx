"use client";

import { medalRarity } from "@hype/contracts/medal-rarity";
import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon, Maximize2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { StageViewer } from "@/components/media-viewer/stage-viewer";

import { MedalArt2D } from "./medal-art";
import type { Medal } from "./medal-catalog";
import { MedalArt3D } from "./medal-model";
import { MedalRarityMark } from "./medal-rarity-mark";

/** The big view's square, in CSS px before ramka fits it to the screen. */
const STAGE = 720;

/** "Epic · Earned · Season 3 and Season 5" or "Epic · Not earned · Reach level 101." */
export function medalCaption(medal: Medal): string {
	return [
		medal.name,
		medalRarity(medal.id),
		medal.earned ? "Earned" : "Not earned",
		medal.earned ? medal.detail : medal.how,
	]
		.filter(Boolean)
		.join(" · ");
}

/**
 * A medal opened big. On a desktop it fills the screen in ramka, the site's
 * full-screen viewer, with the medal in 3D (drag to turn it), arrows to the
 * next medal and the caption under it. On a phone it opens in a sheet of half
 * the screen that scrolls inside, with a button to the same full-screen view.
 */
export function MedalViewer({
	medal,
	medals,
	onClose,
	onSelect,
}: {
	/** The open medal, or null when closed. */
	medal: Medal | null;
	/** The medals the arrows step through (the filtered collection). */
	medals: readonly Medal[];
	onClose: () => void;
	onSelect: (medal: Medal) => void;
}) {
	const phone = useIsMobile();
	const [full, setFull] = useState(false);
	const closed = medal === null;
	// Back closes the full screen too: the next medal starts in the sheet.
	useEffect(() => {
		if (closed) {
			setFull(false);
		}
	}, [closed]);
	const fullOpen = Boolean(medal) && (!phone || full);
	return (
		<>
			{phone ? (
				<BottomSheet
					onOpenChange={(next) => {
						if (!next) {
							setFull(false);
							onClose();
						}
					}}
					open={Boolean(medal) && !full}
					title={medal?.name ?? ""}
				>
					<SheetBody className="px-4 pt-2 pb-6">
						{medal ? (
							<MedalSheetBody medal={medal} onFull={() => setFull(true)} />
						) : null}
					</SheetBody>
				</BottomSheet>
			) : null}
			<MedalFullView
				medal={medal}
				medals={medals}
				onOpenChange={(next) => {
					if (next) {
						return;
					}
					if (phone) {
						setFull(false);
					} else {
						onClose();
					}
				}}
				onSelect={onSelect}
				open={fullOpen}
			/>
		</>
	);
}

function MedalStatus({ medal }: { medal: Medal }) {
	return medal.earned ? (
		<span className="inline-flex items-center gap-1 font-semibold text-emerald-700 text-sm dark:text-emerald-400">
			<CheckIcon aria-hidden="true" className="size-4" />
			Earned
		</span>
	) : (
		<span className="inline-flex items-center gap-1 font-medium text-muted-foreground text-sm">
			<LockIcon aria-hidden="true" className="size-3.5" />
			Not earned yet
		</span>
	);
}

function MedalSheetBody({
	medal,
	onFull,
}: {
	medal: Medal;
	onFull: () => void;
}) {
	return (
		<div className="flex flex-col items-center gap-3 text-center">
			<div
				className={cn(
					"relative aspect-square w-full max-w-[14rem]",
					!medal.earned && "opacity-55 grayscale"
				)}
			>
				<MedalArt3D
					art={medal.art}
					className="size-full items-center justify-center"
					size={160}
				/>
			</div>
			<div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
				<MedalRarityMark className="text-sm" id={medal.id} />
				<MedalStatus medal={medal} />
			</div>
			{medal.detail ? <p className="text-sm">{medal.detail}</p> : null}
			<p className="text-muted-foreground text-sm">{medal.how}</p>
			<Button onClick={onFull} size="sm" variant="outline">
				<Maximize2Icon aria-hidden="true" />
				Full screen
			</Button>
		</div>
	);
}

function MedalFullView({
	medal,
	medals,
	open,
	onOpenChange,
	onSelect,
}: {
	medal: Medal | null;
	medals: readonly Medal[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSelect: (medal: Medal) => void;
}) {
	const items = medals.map((m) => ({
		caption: medalCaption(m),
		id: m.id,
		medal: m,
	}));
	return (
		<StageViewer
			items={items}
			label="Medal"
			onOpenChange={onOpenChange}
			onValueChange={(id) => {
				const next = medals.find((m) => m.id === id);
				if (next) {
					onSelect(next);
				}
			}}
			open={open}
			render={({ medal: m }, active) => (
				<div
					className={cn(
						"flex size-full items-center justify-center",
						!m.earned && "opacity-60 grayscale"
					)}
				>
					{active ? (
						<MedalArt3D
							art={m.art}
							className="size-full items-center justify-center"
							interactive
							size={STAGE / 2}
						/>
					) : (
						<MedalArt2D art={m.art} size={STAGE / 2} />
					)}
				</div>
			)}
			size={STAGE}
			value={medal?.id}
		/>
	);
}
