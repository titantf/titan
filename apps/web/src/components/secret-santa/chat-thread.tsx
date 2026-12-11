"use client";

import type {
	SantaMessage,
	SantaThreadRef,
	SantaThreadView,
} from "@hype/contracts/secret-santa";
import { SANTA_CHAT_MAX, SANTA_REPORT_MAX } from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlagIcon, SendIcon } from "lucide-react";
import type { FormEvent, KeyboardEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { isSubmitEnter } from "@/lib/keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { SANTA_KEY } from "./use-santa";

/** The chat has no socket (like the site chat): an open thread asks every 5 seconds. */
const POLL_MS = 5000;

const threadPath = (id: string) => `/api/secret-santa/threads/${id}`;

function Bubble({ message, other }: { message: SantaMessage; other: string }) {
	const author = message.mine ? "You" : other;
	return (
		<li
			className={cn(
				"flex max-w-[85%] flex-col gap-0.5",
				message.mine ? "items-end self-end" : "items-start self-start"
			)}
		>
			<span className="text-muted-foreground text-xs">
				{author}
				{" · "}
				<RelativeTime date={message.createdAt} />
			</span>
			<span
				className={cn(
					"whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px]",
					message.mine ? "bg-brand/20" : "bg-tint-strong"
				)}
			>
				{message.text}
			</span>
		</li>
	);
}

/** The messages, newest kept in view; reachable by keyboard because it scrolls. */
function MessageList({
	items,
	other,
	loading,
}: {
	items: SantaMessage[];
	other: string;
	loading: boolean;
}) {
	const listRef = useRef<HTMLOListElement>(null);
	const lastId = items.at(-1)?.id;
	useEffect(() => {
		if (lastId && listRef.current) {
			listRef.current.scrollTop = listRef.current.scrollHeight;
		}
	}, [lastId]);
	const empty = loading
		? "Loading messages"
		: "No messages yet. Say hello, or ask what they would like.";
	return (
		<ol
			aria-label={`Messages with ${other}`}
			className="my-3 flex max-h-72 min-h-24 flex-col gap-2.5 overflow-y-auto rounded-lg pr-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			ref={listRef}
			role="log"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
			tabIndex={0}
		>
			{items.length === 0 ? (
				<li className="m-auto text-center text-muted-foreground text-sm">
					{empty}
				</li>
			) : null}
			{items.map((m) => (
				<Bubble key={m.id} message={m} other={other} />
			))}
		</ol>
	);
}

/** Write and send: Enter sends, Shift+Enter starts a new line. */
function Composer({
	threadId,
	other,
	onSent,
}: {
	threadId: string;
	other: string;
	onSent: (message: SantaMessage) => void;
}) {
	const id = useId();
	const [text, setText] = useState("");
	const send = useMutation({
		mutationFn: (message: string) =>
			api.post<{ message: SantaMessage }>(`${threadPath(threadId)}/messages`, {
				text: message,
			}),
		onSuccess: ({ message }) => {
			setText("");
			onSent(message);
		},
	});
	const body = text.trim();
	const ready = body.length > 0 && !send.isPending;
	const submit = (e?: FormEvent) => {
		e?.preventDefault();
		if (ready) {
			send.mutate(body);
		}
	};
	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (isSubmitEnter(e) && !e.shiftKey) {
			e.preventDefault();
			submit();
		}
	};
	return (
		<form className="flex items-end gap-2" onSubmit={submit}>
			<div className="min-w-0 flex-1">
				<Label className="sr-only" htmlFor={`${id}-text`}>
					Message to {other}
				</Label>
				<Textarea
					className="min-h-10"
					id={`${id}-text`}
					maxLength={SANTA_CHAT_MAX}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={onKeyDown}
					placeholder="Write a message"
					rows={1}
					value={text}
				/>
			</div>
			<Button
				aria-label="Send message"
				disabled={!ready}
				size="icon-lg"
				type="submit"
			>
				<SendIcon aria-hidden="true" className="size-4" />
			</Button>
		</form>
	);
}

/** "Report this chat": a reason, then a ticket staff can follow. */
function ReportForm({
	threadId,
	onDone,
}: {
	threadId: string;
	onDone: () => void;
}) {
	const id = useId();
	const [reason, setReason] = useState("");
	const [error, setError] = useState("");
	const report = useMutation({
		mutationFn: () =>
			api.post<{ number: number }>(`${threadPath(threadId)}/report`, {
				reason: reason.trim(),
			}),
		onSuccess: (res) => {
			toast.success(
				`Reported. Staff will read this chat (ticket #${res.number}).`
			);
			onDone();
		},
	});
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (reason.trim().length < 3) {
			setError("Say what is wrong, in a few words.");
			return;
		}
		report.mutate();
	};
	return (
		<form
			className="space-y-2 rounded-xl bg-tint p-3"
			noValidate
			onSubmit={submit}
		>
			<Label htmlFor={`${id}-reason`}>What is wrong with this chat?</Label>
			<Textarea
				aria-describedby={error ? `${id}-error` : undefined}
				aria-invalid={error ? true : undefined}
				id={`${id}-reason`}
				maxLength={SANTA_REPORT_MAX}
				onChange={(e) => {
					setReason(e.target.value);
					setError("");
				}}
				rows={2}
				value={reason}
			/>
			{error ? (
				<p className="text-destructive text-sm" id={`${id}-error`}>
					{error}
				</p>
			) : null}
			<p className="text-muted-foreground text-xs">
				Staff can read this chat once you report it.
			</p>
			<div className="flex gap-2">
				<Button disabled={report.isPending} type="submit" variant="destructive">
					Send report
				</Button>
				<Button onClick={onDone} type="button" variant="ghost">
					Cancel
				</Button>
			</div>
		</form>
	);
}

/**
 * One private thread. The Santa side is always shown as "Your Secret Santa"
 * to the recipient (the server sends no name until the parcel is opened).
 */
export function ChatThread({ thread }: { thread: SantaThreadRef }) {
	const id = useId();
	const client = useQueryClient();
	const key = [...SANTA_KEY, "thread", thread.id] as const;
	const [reporting, setReporting] = useState(false);
	const query = useQuery({
		queryFn: () =>
			api.get<SantaThreadView>(`${threadPath(thread.id)}/messages`),
		queryKey: key,
		refetchInterval: livePoll(thread.closed ? false : POLL_MS),
		retry: false,
	});
	const view = query.data ?? { ...thread, items: [] };
	const other = view.counterpart;
	const append = (message: SantaMessage) =>
		client.setQueryData<SantaThreadView>(key, (prev) =>
			prev ? { ...prev, items: [...prev.items, message] } : prev
		);
	return (
		<section
			aria-labelledby={`${id}-title`}
			className="flex flex-col rounded-2xl bg-card p-4"
		>
			<div className="mb-1 flex items-start justify-between gap-3">
				<div className="min-w-0">
					<h3 className="truncate font-bold" id={`${id}-title`}>
						Chat with {other}
					</h3>
					<p className="text-muted-foreground text-xs">
						{thread.role === "santa"
							? "You give to this player. They see you as Your Secret Santa."
							: "This player gives to you. Their name stays secret until you open the parcel."}
					</p>
				</div>
				<Button
					aria-expanded={reporting}
					aria-label={`Report the chat with ${other}`}
					onClick={() => setReporting(!reporting)}
					size="icon-sm"
					variant="ghost"
				>
					<FlagIcon aria-hidden="true" className="size-4" />
				</Button>
			</div>
			{reporting ? (
				<ReportForm onDone={() => setReporting(false)} threadId={thread.id} />
			) : null}
			{query.error ? (
				<QueryError error={query.error} onRetry={query.refetch} />
			) : (
				<MessageList
					items={view.items}
					loading={query.isPending}
					other={other}
				/>
			)}
			{view.closed ? (
				<p className="rounded-xl bg-tint px-3 py-2 text-muted-foreground text-sm">
					This chat is closed. You can still read it.
				</p>
			) : (
				<Composer onSent={append} other={other} threadId={thread.id} />
			)}
		</section>
	);
}
