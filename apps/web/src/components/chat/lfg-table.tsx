import type { LfgParty } from "@hype/contracts/chat";
import { Badge } from "@hype/ui/components/badge";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { MicIcon, UserPlusIcon } from "lucide-react";

import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";

import { AuthorAvatar, AuthorName } from "./author";

/** LFG party board rows (legacy lfg.php table); `words` are marked. */
export function LfgTable({
	parties,
	words = [],
}: {
	parties: LfgParty[];
	words?: readonly string[];
}) {
	return (
		<div className="overflow-x-auto rounded-lg border">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className="w-10" />
						<TableHead className="w-12">Voice</TableHead>
						<TableHead className="w-20">Players</TableHead>
						<TableHead>Title</TableHead>
						<TableHead>Leader</TableHead>
						<TableHead>Tags</TableHead>
						<TableHead>Description</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{parties.map((party) => (
						<TableRow key={party.id}>
							<TableCell>
								<a
									aria-label="Join party: add the leader as a friend on Steam"
									className="hover:bg-muted inline-flex size-7 items-center justify-center rounded-md border"
									href={`steam://friends/add/${party.leader.steamId}`}
									title="Join party: add as friend on Steam"
								>
									<UserPlusIcon className="size-3.5" />
								</a>
							</TableCell>
							<TableCell>
								{party.voice ? (
									<span title="This party requires you to use voice chat.">
										<MicIcon aria-label="Voice required" className="size-4" />
									</span>
								) : null}
							</TableCell>
							<TableCell className="font-mono tabular-nums">
								{party.players}
							</TableCell>
							<TableCell>
								<p className="font-medium">
									<Highlight text={party.title} words={words} />
								</p>
								<RelativeTime
									className="text-muted-foreground text-xs"
									date={party.createdAt}
									withTitle
								/>
							</TableCell>
							<TableCell>
								<span className="flex items-center gap-2">
									<AuthorAvatar author={party.leader} size="sm" />
									<AuthorName author={party.leader} />
									<a
										className="text-muted-foreground text-xs hover:underline"
										href={`https://steamcommunity.com/profiles/${party.leader.steamId}`}
										rel="noopener noreferrer"
										target="_blank"
									>
										Steam
									</a>
								</span>
							</TableCell>
							<TableCell>
								<div className="flex max-w-xs flex-wrap gap-1">
									{party.tags.map((tag) => (
										<Badge key={tag} variant="secondary">
											<Highlight text={tag} words={words} />
										</Badge>
									))}
								</div>
							</TableCell>
							<TableCell className="text-muted-foreground max-w-sm whitespace-pre-wrap">
								<Highlight text={party.description} words={words} />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}
