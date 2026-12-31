"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { useMemo, useState } from "react";

import { familySheet } from "./badge-family-sheet";
import { useHolders } from "./badge-window-holders";
import { BADGE_FAMILIES, type BadgeFamily } from "./badge-window-model";
import {
	type BadgeFamilyRequest,
	type BadgeLadderRequest,
	type BadgeSheetRequest,
	type BadgeWindowRequest,
	requestKind,
} from "./badge-window-store";
import { BadgeSheetView } from "./badge-window-tiles";
import { ladderSheet } from "./staff-sheets";

// The badge window (#773, #1430): every badge, medal and level opens here.
// Career, season and rebirth badges share it with tabs; any other badge
// brings its own sheet (badge-sheet.ts, staff-sheets.tsx). A dialog on a tablet or desktop; on
// a phone the shared dialog is a drawer of half the screen that scrolls
// inside, its header pinned. A chunk of its own, mounted at the first open
// (badge-window-host.tsx).

const FAMILY_NAMES: Record<BadgeFamily, string> = {
	career: "Career",
	rebirth: "Rebirth",
	season: "Season",
};

function FamilyWindow({ request }: { request: BadgeFamilyRequest }) {
	const [family, setFamily] = useState<BadgeFamily>(request.family);
	const { holder, viewer } = useHolders(request);
	const sheet = familySheet(family, holder, viewer);
	return (
		<>
			<DialogHeader>
				<DialogTitle>{sheet.title}</DialogTitle>
				<DialogDescription>{sheet.note}</DialogDescription>
				<Tabs
					onValueChange={(value) => setFamily(value as BadgeFamily)}
					value={family}
				>
					<TabsList className="w-full sm:w-fit">
						{BADGE_FAMILIES.map((f) => (
							<TabsTrigger key={f} value={f}>
								{FAMILY_NAMES[f]}
							</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
			</DialogHeader>
			<BadgeSheetView
				key={family}
				sheet={{ ...sheet, selected: request.selected }}
			/>
		</>
	);
}

function SheetWindow({
	request,
}: {
	request: BadgeLadderRequest | BadgeSheetRequest;
}) {
	const sheet = useMemo(
		() => ("source" in request ? ladderSheet(request) : request.sheet()),
		[request]
	);
	return (
		<>
			<DialogHeader>
				<DialogTitle>{sheet.title}</DialogTitle>
				<DialogDescription>{sheet.note}</DialogDescription>
			</DialogHeader>
			<BadgeSheetView sheet={sheet} />
		</>
	);
}

export function BadgeWindow({
	open,
	onOpenChange,
	request,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	request: BadgeWindowRequest;
}) {
	// A new press starts the window over, on the badge that was pressed.
	const [shown, setShown] = useState({ press: 0, request });
	if (shown.request !== request) {
		setShown({ press: shown.press + 1, request });
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent
				className="sm:max-w-2xl"
				data-badge-window={requestKind(request)}
			>
				{"family" in request ? (
					<FamilyWindow key={shown.press} request={request} />
				) : (
					<SheetWindow key={shown.press} request={request} />
				)}
			</DialogContent>
		</Dialog>
	);
}
