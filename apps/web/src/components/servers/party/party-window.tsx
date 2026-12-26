"use client";

import type { Party } from "@hype/contracts/party";
import { BottomSheet } from "@hype/ui/components/bottom-sheet";
import { Popover, PopoverContent } from "@hype/ui/components/popover";
import { SheetBody, SheetFooter } from "@hype/ui/components/sheet-parts";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import { cn } from "@hype/ui/lib/utils";
import { type RefObject, useState } from "react";

import { MapPicture } from "@/components/servers/map-picture";

import { PartyFoot } from "./party-foot";
import { InviteBox, InvitePlayer, JoinModeBox } from "./party-invite";
import { PartyMembers, PartyRequests } from "./party-members";
import { partyTitle, readiness, readyCount, targetLine } from "./party-model";
import { PartyHeadButtons, type PartySheet, PartySheets } from "./party-sheets";

type Tab = "invite" | "party";

const TAB =
	"flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-tint aria-selected:text-foreground";

/** What the party plays, small: picture, name and kind. */
function HeadTitle({ party }: { party: Party }) {
	return (
		<span className="flex min-w-0 items-center gap-3">
			<MapPicture
				className="h-10 w-14 shrink-0 rounded-[10px]"
				height={40}
				map={party.map}
				px={56}
				width={56}
			/>
			<span className="min-w-0 text-left">
				<span className="block truncate font-display font-extrabold text-base uppercase leading-tight">
					{partyTitle(party)}
				</span>
				<span className="block truncate font-normal font-sans text-muted-foreground text-xs normal-case">
					{targetLine(party)}
				</span>
			</span>
		</span>
	);
}

function Inside({
	onSheet,
	party,
	steamId,
}: {
	onSheet: (sheet: PartySheet) => void;
	party: Party;
	steamId: string | null;
}) {
	const [tab, setTab] = useState<Tab>("party");
	return (
		<>
			<div
				className="flex shrink-0 items-center gap-1 px-4 pb-2"
				role="tablist"
			>
				<button
					aria-controls="party-tab"
					aria-selected={tab === "party"}
					className={TAB}
					onClick={() => setTab("party")}
					role="tab"
					type="button"
				>
					Party
					<span className="text-xs tabular-nums">
						{party.members.length}/{party.size}
					</span>
				</button>
				<button
					aria-controls="party-tab"
					aria-selected={tab === "invite"}
					className={TAB}
					onClick={() => setTab("invite")}
					role="tab"
					type="button"
				>
					Invite
				</button>
				{party.members.length > 1 ? (
					<span className="ml-auto text-muted-foreground text-xs tabular-nums">
						{readyCount(readiness(party))}
					</span>
				) : null}
			</div>
			<SheetBody className="px-4 pb-3">
				<div className="space-y-2" id="party-tab" role="tabpanel">
					{tab === "party" ? (
						<>
							<PartyRequests requests={party.requests} />
							<PartyMembers
								className="space-y-1"
								look="rows"
								onInvite={() => setTab("invite")}
								party={party}
								steamId={steamId}
							/>
						</>
					) : (
						<>
							<InvitePlayer party={party} />
							<InviteBox party={party} />
							<JoinModeBox party={party} />
						</>
					)}
				</div>
			</SheetBody>
			{tab === "party" ? (
				<SheetFooter className="px-4 pt-2 md:pb-4">
					<PartyFoot
						onPick={() => onSheet("pick")}
						party={party}
						steamId={steamId}
					/>
				</SheetFooter>
			) : null}
		</>
	);
}

/**
 * The party over any page: a window above the bar, on phones a drawer from
 * the bottom, both with the same inside.
 */
export function PartyWindow({
	anchor,
	onOpenChange,
	open,
	party,
	steamId,
}: {
	/** The bar. */
	anchor: RefObject<HTMLElement | null>;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	party: Party;
	steamId: string | null;
}) {
	const phone = usePhone();
	const [sheet, setSheet] = useState<PartySheet>(null);
	const onSheet = (next: PartySheet) => {
		if (next) {
			onOpenChange(false);
		}
		setSheet(next);
	};
	const inside = <Inside onSheet={onSheet} party={party} steamId={steamId} />;
	const buttons = <PartyHeadButtons onSheet={onSheet} party={party} />;
	return (
		<>
			{phone ? (
				<BottomSheet
					actions={buttons}
					onOpenChange={onOpenChange}
					open={open}
					title={<HeadTitle party={party} />}
				>
					{inside}
				</BottomSheet>
			) : (
				<Popover
					onOpenChange={(next, { event }) => {
						// The bar's own button closes it: it is no press outside.
						if (next || !anchor.current?.contains(event.target as Node)) {
							onOpenChange(next);
						}
					}}
					open={open}
				>
					<PopoverContent
						align="end"
						anchor={anchor}
						aria-label="Your party"
						className={cn(
							"max-h-[min(620px,var(--available-height))] w-[400px]",
							"gap-0 overflow-hidden rounded-3xl p-0 shadow-xl"
						)}
						// Low windows get a lower one, never one beside the bar.
						collisionAvoidance={{ fallbackAxisSide: "none", side: "none" }}
						collisionPadding={12}
						side="top"
						sideOffset={8}
					>
						<div className="flex shrink-0 items-center gap-2 p-4 pb-3">
							<div className="min-w-0 flex-1">
								<HeadTitle party={party} />
							</div>
							{buttons}
						</div>
						{inside}
					</PopoverContent>
				</Popover>
			)}
			<PartySheets onSheet={setSheet} party={party} sheet={sheet} />
		</>
	);
}
