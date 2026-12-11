"use client";

import type {
	StaffItemDetail,
	StaffItemDraft,
} from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon, ExternalLinkIcon, HammerIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { PageHeader } from "@/components/site/page-header";

import { ItemActions } from "./item-actions";
import { ItemStatePill } from "./item-bits";
import { ADMIN_EDIT_NOTE, ITEMS_HREF } from "./item-pages";
import { cleanItemName } from "./items-format";
import { itemHref } from "./items-table";

/** "All items", the way back to the list. */
export function BackToItems() {
	return (
		<Button
			nativeButton={false}
			render={<Link href={ITEMS_HREF} />}
			variant="outline"
		>
			<ArrowLeftIcon />
			All items
		</Button>
	);
}

/**
 * Title row of the editor: the item's saved name and where it stands, the
 * way back to the list, and the owner's retire, restore and duplicate.
 * `blocked`: unsaved changes, so those actions wait.
 */
export function EditorHeader({
	detail,
	draft,
	isRoot,
	blocked,
}: {
	detail: StaffItemDetail | null;
	draft: StaffItemDraft | null;
	isRoot: boolean;
	blocked: boolean;
}) {
	if (!detail) {
		return (
			<PageHeader
				actions={<BackToItems />}
				description={
					draft
						? `Starts from the workshop submission "${draft.submission.title}" by ${draft.submission.author}. Nothing is saved until you create the item.`
						: "A new item is hidden from the shop until it has a price above 0. Every new item needs a reason for the audit log."
				}
				title="New item"
			/>
		);
	}
	const { item, facts } = detail;
	const id = item.legacyId === null ? item.id : `#${item.legacyId}`;
	return (
		<PageHeader
			actions={
				<>
					<BackToItems />
					{isRoot ? (
						<ItemActions blocked={blocked} facts={facts} item={item} />
					) : null}
				</>
			}
			badge={
				<ItemStatePill item={{ sale: item.values.sale, state: item.state }} />
			}
			description={
				isRoot
					? `Item ${id}, ${item.values.quality} ${item.values.type}. Changes reach the shop and the game as soon as you save.`
					: `Item ${id}, ${item.values.quality} ${item.values.type}. ${ADMIN_EDIT_NOTE}`
			}
			title={cleanItemName(item.values.name) || "Unnamed item"}
		/>
	);
}

/** Where the submission stands, in one line. */
function draftHint({ submission }: StaffItemDraft): string {
	if (submission.usedByItemId) {
		return "An item was already made from this submission. One submission makes one item.";
	}
	return submission.result === "pending"
		? "Pending: you can accept it when you create the item."
		: "Accepted by staff.";
}

/** What the workshop draft says to check, and its submission. */
export function DraftNotes({ draft }: { draft: StaffItemDraft }) {
	const { submission, notes } = draft;
	return (
		<Panel aria-label="Workshop submission" className="bg-warning/12">
			<PanelTitle
				actions={
					submission.usedByItemId ? (
						<Button
							nativeButton={false}
							render={<Link href={itemHref(submission.usedByItemId)} />}
							size="sm"
						>
							Open its item
						</Button>
					) : (
						<Button
							nativeButton={false}
							render={
								<Link
									href={`/workshop/${submission.id}` as Route}
									prefetch={false}
									target="_blank"
								/>
							}
							size="sm"
							variant="outline"
						>
							Submission
							<ExternalLinkIcon aria-hidden />
							<span className="sr-only">(opens in a new tab)</span>
						</Button>
					)
				}
				hint={draftHint(draft)}
				icon={HammerIcon}
				title={`From "${submission.title}" by ${submission.author}`}
			/>
			{notes.length > 0 ? (
				<ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
					{notes.map((note) => (
						<li key={note}>{note}</li>
					))}
				</ul>
			) : null}
		</Panel>
	);
}
