"use client";

// What a player can do with one message of a guild or group chat: see who read
// it, report it, remove it. One set of dialogs for the whole chat; the rows
// only have the buttons.
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { lazy, useState } from "react";

import { ActionsButton } from "@/components/core/actions-button";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import type { OwnMenuRow } from "@/components/site/own-menu";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { useMessageRows } from "../message-rows";
import { TickIcon } from "../message-ticks";
import { useRemoveMessage } from "./group-actions";
import type { ChatMessageView, ChatPlace } from "./group-queries";

export type MessageTask = "reads" | "remove" | "report";

const loadMenu = () => import("./message-menu");
const MessageMenu = lazy(loadMenu);
const preload = preloadChunk(loadMenu);

const ReadByDialog = dynamic(
	() => import("./read-by-dialog").then((m) => m.ReadByDialog),
	{ ssr: false }
);

const TRIGGER = (
	<ActionsButton
		className="shrink-0 text-muted-foreground opacity-60 hover:opacity-100 focus-visible:opacity-100"
		label="Message actions"
		size="icon-sm"
	/>
);

function Dialogs({
	chat,
	id,
	onOpenChange,
	open,
	task,
}: {
	chat: ChatPlace;
	/** The message. */
	id: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	task: MessageTask;
}) {
	const remove = useRemoveMessage(chat);
	const state = { onOpenChange, open };
	if (task === "reads") {
		return <ReadByDialog chat={chat} messageId={id} {...state} />;
	}
	if (task === "report") {
		return (
			<ReportContentDialog targetId={id} type="group_message" {...state} />
		);
	}
	return (
		<ConfirmDialog
			confirmLabel="Remove"
			description="It goes away for everyone. A line stays that says a message was removed."
			destructive
			onConfirm={() => remove.mutate(id)}
			title="Remove this message?"
			{...state}
		/>
	);
}

/** The buttons of the rows, and the dialogs they open. */
export function useMessageTasks(chat: ChatPlace) {
	const [picked, setPicked] = useState<{
		id: string;
		open: boolean;
		task: MessageTask;
	} | null>(null);
	const messageRows = useMessageRows();
	const pick = (id: string, task: MessageTask) =>
		setPicked({ id, open: true, task });
	return {
		actions: (message: ChatMessageView) => (
			<LazyMenu
				popup={
					<MessageMenu
						message={message}
						onPick={(task) => pick(message.id, task)}
						trigger={TRIGGER}
					/>
				}
				preload={preload}
				trigger={TRIGGER}
			/>
		),
		dialogs: picked ? (
			<Dialogs
				chat={chat}
				id={picked.id}
				key={`${picked.id}-${picked.task}`}
				onOpenChange={(open) => setPicked({ ...picked, open })}
				open={picked.open}
				task={picked.task}
			/>
		) : null,
		menu: (message: ChatMessageView): OwnMenuRow[] => {
			const { canRemove, id, mine } = message;
			const rows: OwnMenuRow[] = [
				mine
					? { id: "reads", label: "Read by", run: () => pick(id, "reads") }
					: { id: "report", label: "Report", run: () => pick(id, "report") },
			];
			if (canRemove) {
				rows.push({
					danger: true,
					id: "remove",
					label: "Remove for everyone",
					run: () => pick(id, "remove"),
				});
			}
			return [...messageRows(message, message.sender), ...rows];
		},
		ticks: ({ id, readByAll }: ChatMessageView) => {
			const label = readByAll ? "Read by everyone" : "Sent";
			return (
				<button
					aria-haspopup="dialog"
					aria-label={`${label}. Show who read it`}
					className={cn(
						"relative rounded-sm outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring",
						readByAll ? "text-brand-text" : "hover:text-foreground"
					)}
					onClick={() => pick(id, "reads")}
					title={`${label}. Show who read it`}
					type="button"
				>
					<TickIcon read={readByAll === true} />
				</button>
			);
		},
	};
}
