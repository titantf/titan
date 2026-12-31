import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import type { ReactNode } from "react";

import { PageHeader } from "@/components/site/page-header";
import { SampleSkeleton, SKULLET_BLOCK } from "@/components/site/skullet";

/** Cell words of different lengths, so each column measures like a real one. */
const WORDS = [
	"Player name",
	"A longer player name",
	"Name",
	"Some words",
	"Player",
	"A name of middling size",
	"Short",
	"Player one",
];

/**
 * The LFG and couples pages while they load: the real header,
 * toolbar and table drawn from layout samples, every word hidden behind
 * Skullet's bars.
 */
export function TablePageSkeleton({
	id,
	label,
	title,
	description,
	toolbar,
	columns,
	ranked = false,
	rows = 8,
}: {
	id: string;
	label: string;
	title: string;
	description: string;
	/** The page's own search, filters and sort. */
	toolbar?: ReactNode;
	columns: readonly string[];
	/** The first column is a rank (a short number). */
	ranked?: boolean;
	rows?: number;
}) {
	// The column that shows a rank number instead of a word (none: -1).
	const rankColumn = ranked ? 0 : -1;
	return (
		<SampleSkeleton id={id} label={label}>
			<PageHeader description={description} title={title} />
			{toolbar ? <div className="mb-4">{toolbar}</div> : null}
			<div className="overflow-x-auto rounded-lg bg-tint">
				<Table>
					<TableHeader>
						<TableRow>
							{columns.map((column) => (
								<TableHead key={column}>{column}</TableHead>
							))}
						</TableRow>
					</TableHeader>
					<TableBody>
						{WORDS.slice(0, rows).map((word, row) => (
							<TableRow key={word}>
								{columns.map((column, col) => (
									<TableCell key={column}>
										{`${col === rankColumn ? row + 1 : word}`}
									</TableCell>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</SampleSkeleton>
	);
}

/**
 * The chat page is an app view: exactly one window tall, so the page itself
 * never scrolls and only the panes inside it do. `--shell-chrome` (site
 * layout) is what the phone's bottom bar and the safe areas take, and
 * `--page-top` is the gap <main> keeps above every page. `dvh` follows a
 * phone's address bar as it hides. The clip is a guard: nothing a pane
 * holds may make the page taller than the window.
 *
 * `@container/chat`: the open side menu takes up to 288px of the window, so the
 * list and the conversation stand side by side by the room they have, not by
 * the window's width. Under 40rem one shows at a time, as on a phone.
 */
export const CHAT_VIEW =
	"@container/chat flex h-[calc(100dvh-var(--shell-chrome,0rem)-var(--page-top,0rem))] min-h-0 gap-3 overflow-y-clip md:pb-3";

/**
 * A channel open on a phone fills the screen from the top, like a chat app:
 * the view takes back the page-top gap, and the header's own padding keeps
 * the name clear of the edge. From `md` both panes show and the gap stays.
 */
export const CHAT_VIEW_OPEN =
	"max-md:-mt-(--page-top) max-md:h-[calc(100dvh-var(--shell-chrome,0rem))]";

const CHANNELS = [
	["Channel name", "The last message, cut short"],
	["A longer channel name", "A message"],
	["Name", "The last message of the channel"],
	["Channel", "Some words"],
	["Another channel", "The last message, cut short"],
	["Party", "A message from a player"],
	["Trade talk", "Some words"],
];

const MESSAGES = [
	"A message of a few words",
	"A longer message that runs on for a while before it stops",
	"Short",
	"A message of a few words",
	"Another message, of middling length",
	"A reply",
];

/** The conversation's half of the chat page. */
function ChannelSample() {
	return (
		<div className="flex flex-1 flex-col gap-4 p-4">
			{MESSAGES.map((text, n) => (
				<p
					className="w-fit max-w-[66%] rounded-[20px] px-4 py-2 text-sm"
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, the position is the identity
					key={n}
				>
					{text}
				</p>
			))}
		</div>
	);
}

/** The chat page while it loads, beside the list that is there already. */
export function ChannelSkeleton() {
	return (
		<SampleSkeleton id="chat-channel" label="Loading the chat">
			<ChannelSample />
		</SampleSkeleton>
	);
}

/**
 * The two panes of Chat and Messages (chat-shell.tsx) while they load: the
 * list, then the conversation, drawn by Skullet from layout samples.
 */
export function ChatSkeleton() {
	return (
		<SampleSkeleton id="chat" label="Loading the chat">
			<div className={CHAT_VIEW}>
				<div className="w-full shrink-0 space-y-3 px-4 md:rounded-3xl md:bg-card md:pt-5 md:@min-[40rem]/chat:w-[340px] lg:@min-[40rem]/chat:w-[372px]">
					<p className="font-semibold text-xl">Chat</p>
					<div className="h-10 w-full rounded-full" {...SKULLET_BLOCK} />
					<ul className="space-y-1">
						{CHANNELS.map(([name, last]) => (
							<li
								className="flex items-center gap-3 rounded-2xl px-3 py-2.5"
								key={name}
							>
								<span
									className="size-11 shrink-0 rounded-full"
									{...SKULLET_BLOCK}
								/>
								<span className="min-w-0 flex-1">
									<span className="flex items-baseline gap-1.5">
										<span className="min-w-0 truncate font-bold text-[15px]">
											{name}
										</span>
										<span className="ml-auto shrink-0 text-xs">1 hour ago</span>
									</span>
									<span className="mt-0.5 flex items-center gap-2">
										<span className="min-w-0 truncate text-sm">{last}</span>
										<span className="ml-auto shrink-0 text-xs">12/24</span>
									</span>
								</span>
							</li>
						))}
					</ul>
				</div>
				<div className="hidden flex-1 md:@min-[40rem]/chat:flex">
					<ChannelSample />
				</div>
			</div>
		</SampleSkeleton>
	);
}
