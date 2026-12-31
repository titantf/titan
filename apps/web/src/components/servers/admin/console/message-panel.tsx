"use client";

import type { ConsoleServer } from "@hype/contracts/server-console";
import {
	cleanServerMessage,
	SERVER_MESSAGE_SHOW_LABELS,
	SERVER_MESSAGE_SHOWS,
	type ServerMessageShow,
	serverMessageProblem,
} from "@hype/contracts/server-messages";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { Spinner } from "@hype/ui/components/spinner";
import { Textarea } from "@hype/ui/components/textarea";
import { MegaphoneIcon, ServerIcon } from "lucide-react";
import { useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Flag } from "@/components/core/flag";

import { useSendMessage } from "./console-queries";
import { SentMessages } from "./sent-messages";

const TEXT_ID = "server-message";
const NOTE_ID = "server-message-note";
const SHOW_OPTIONS = SERVER_MESSAGE_SHOWS.map((value) => ({
	label: SERVER_MESSAGE_SHOW_LABELS[value],
	value,
}));

const countOf = (n: number) => (n === 1 ? "1 server" : `${n} servers`);

/** Which servers get it: all of them, or the ticked ones. */
function TargetPicker({
	onChange,
	picked,
	servers,
}: {
	onChange: (ids: string[]) => void;
	/** Empty = all servers. */
	picked: readonly string[];
	servers: readonly ConsoleServer[];
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" />}>
				<ServerIcon data-icon="inline-start" />
				{picked.length === 0 ? "All servers" : countOf(picked.length)}
			</DropdownMenuTrigger>
			<DropdownMenuContent className="max-h-[50dvh] overflow-y-auto">
				<DropdownMenuCheckboxItem
					checked={picked.length === 0}
					onCheckedChange={() => onChange([])}
				>
					All servers
				</DropdownMenuCheckboxItem>
				{servers.map((server) => (
					<DropdownMenuCheckboxItem
						checked={picked.includes(server.id)}
						key={server.id}
						onCheckedChange={(on) =>
							onChange(
								on
									? [...picked, server.id]
									: picked.filter((id) => id !== server.id)
							)
						}
					>
						<Flag className="h-3 w-4.5" code={server.countryId} />
						<span className="max-w-64 truncate">{server.name}</span>
						{server.online ? null : (
							<span className="text-muted-foreground">Offline</span>
						)}
					</DropdownMenuCheckboxItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** One message to the players on all servers, or on some of them (#2906). */
export function MessagePanel({
	servers,
}: {
	servers: readonly ConsoleServer[];
}) {
	const [text, setText] = useState("");
	const [show, setShow] = useState<ServerMessageShow>("chat");
	const [picked, setPicked] = useState<string[]>([]);
	const [asking, setAsking] = useState(false);
	const send = useSendMessage(() => setText(""));
	const targets =
		picked.length === 0
			? servers
			: servers.filter((server) => picked.includes(server.id));
	const online = targets.filter((server) => server.online).length;
	const problem = serverMessageProblem(text);
	const warning = text.trim() && problem ? problem : null;
	const off = targets.length - online;
	return (
		<Panel aria-label="Message to all servers" className="space-y-3">
			<PanelTitle
				hint="Every player on these servers sees it once, right away."
				title="Message to all servers"
			/>
			<form
				className="space-y-3"
				onSubmit={(e) => {
					e.preventDefault();
					if (!(problem || send.isPending) && online > 0) {
						setAsking(true);
					}
				}}
			>
				<div className="space-y-1.5">
					<label className="sr-only" htmlFor={TEXT_ID}>
						Message
					</label>
					<Textarea
						aria-describedby={NOTE_ID}
						aria-invalid={warning !== null}
						id={TEXT_ID}
						maxLength={1000}
						onChange={(e) => setText(e.target.value)}
						placeholder="The servers restart in 10 minutes."
						// Words typed while it is sent would be gone with it.
						readOnly={send.isPending}
						value={text}
					/>
					<p
						className={
							warning ? "text-sm text-warning" : "text-muted-foreground text-sm"
						}
						id={NOTE_ID}
					>
						{warning ?? "It goes in the staff log with your name."}
					</p>
				</div>
				<FilterChips
					label="How it shows"
					onChange={setShow}
					options={SHOW_OPTIONS}
					value={show}
				/>
				<div className="flex flex-wrap items-center gap-2">
					<TargetPicker
						onChange={setPicked}
						picked={picked}
						servers={servers}
					/>
					<Button
						busy={send.isPending}
						disabled={problem !== null || online === 0}
						type="submit"
					>
						{send.isPending ? (
							<Spinner />
						) : (
							<MegaphoneIcon data-icon="inline-start" />
						)}
						Send message
					</Button>
				</div>
			</form>
			<ConfirmDialog
				body={
					<p className="wrap-anywhere rounded-lg bg-tint px-3 py-2 text-sm">
						{cleanServerMessage(text)}
					</p>
				}
				confirmLabel="Send"
				description={
					off > 0
						? `${countOf(off)} offline will not get it. You can't take a message back.`
						: "You can't take a message back."
				}
				onConfirm={() =>
					send.mutate({
						servers: picked.length === 0 ? "all" : picked,
						show,
						text,
					})
				}
				onOpenChange={setAsking}
				open={asking}
				title={`Send to ${countOf(online)}?`}
			/>
			<SentMessages servers={servers} />
		</Panel>
	);
}
