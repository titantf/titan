"use client";

// Suggest a change of one weapon or subtitle (#1706): pick it, change it with
// old and new in view all the time (#1870), see what others suggest for it,
// say why. In a list of bans the pick is the change: a ban, or the end of one.
import {
	balanceWeapons,
	sameAttributes,
} from "@hype/contracts/balance/changes";
import { balanceProblems } from "@hype/contracts/balance/limits";
import {
	type BalanceAttribute,
	type BalanceListId,
	type BalanceWeapon,
	flipBan,
	isBanList,
	isTextList,
	listItem,
} from "@hype/contracts/balance/lists";
import { statLines, statWords } from "@hype/contracts/balance/stat-words";
import {
	type BalanceLive,
	type BalanceSuggestion,
	type BalanceSuggestionPage,
	suggestionKey,
} from "@hype/contracts/balance/suggestions";
import { searchIndex } from "@hype/contracts/mvm/catalog/search";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { AttributeChanges } from "@/components/balance/attribute-changes";
import { BalanceFields } from "@/components/balance/balance-fields";
import { BalanceListSelect } from "@/components/balance/list-select";
import { WeaponTile } from "@/components/balance/weapon-tile";
import { SendError } from "@/components/core/send-error";
import {
	useCloseDialog,
	useDialogGuard,
} from "@/components/site/route-dialog/context";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { api, errorMessage } from "@/lib/api-client";
import { draftPreview, tidyDraft } from "@/lib/balance/draft";
import { draftKey, draftVersion } from "@/lib/form-draft";
import { toast } from "@/lib/toast";

import { ChangeLayout } from "./change-layout";
import { ReasonField } from "./reason-field";
import { SuggestionStatus } from "./suggestion-parts";
import { suggestHref, votesHref } from "./vote-links";

const SearchPicker = dynamic(
	() =>
		import("@/components/mvm/options/search-picker").then(
			(m) => m.SearchPicker<BalanceWeapon>
		),
	{ ssr: false }
);

const suggestionHref = (id: string) => `/workshop/balance/${id}` as Route;

/** Without the item number: the search finds it, players do not need it. */
const rowOf = (list: BalanceListId) => {
	const isPlain = isBanList(list) || isTextList(list);
	return ({ attributes, name }: BalanceWeapon) => ({
		group: "",
		label: name,
		means: isPlain ? attributes.map(statWords).join(" · ") : undefined,
		name,
		stats: isPlain ? undefined : statLines(attributes),
	});
};

const iconOf = ({ id }: BalanceWeapon) => (
	<WeaponTile className="size-10" id={id} />
);

const sendProblem = (error: unknown) =>
	errorMessage(error, "Could not send the suggestion");

/** What the search for one says, by what the list is. */
const PICK = {
	bans: {
		description: "Search by the weapon's name.",
		placeholder: "Huntsman, Direct Hit…",
	},
	stats: {
		description: "Search by the weapon's name or by what it does.",
		placeholder: "Scattergun, fire rate…",
	},
	text: {
		description: "Search by the words in it or by its episode.",
		placeholder: "A few words of the text, Episode 10b…",
	},
};

function pickWords(list: BalanceListId) {
	if (isTextList(list)) {
		return PICK.text;
	}
	return isBanList(list) ? PICK.bans : PICK.stats;
}

/** What waits for votes or staff on this weapon. */
function useOthers(list: BalanceListId, weapon: string) {
	return useQuery({
		queryFn: async () => {
			const [open, passed] = await Promise.all(
				(["open", "passed"] as const).map((view) =>
					api.get<BalanceSuggestionPage>(`/api/balance/${list}/suggestions`, {
						view,
						weapon,
					})
				)
			);
			return [...(open?.items ?? []), ...(passed?.items ?? [])];
		},
		queryKey: ["balance", list, "suggestions", weapon],
	});
}

function Others({
	items,
	list,
	same,
}: {
	items: readonly BalanceSuggestion[];
	list: BalanceListId;
	same: BalanceSuggestion | undefined;
}) {
	return (
		<section className="space-y-2 rounded-xl bg-card p-4">
			<h2 className="font-semibold text-sm">
				Suggested for this {listItem(list)} already
			</h2>
			<ul className="grid gap-2">
				{items.map((item) => (
					<li
						className={
							item.id === same?.id
								? "space-y-2 rounded-lg bg-warning/15 p-3"
								: "space-y-2 rounded-lg bg-tint p-3"
						}
						key={item.id}
					>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<SuggestionStatus status={item.status} />
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href={suggestionHref(item.id)}
							>
								Open
							</Link>
						</div>
						<AttributeChanges after={item.after} before={item.before} />
					</li>
				))}
			</ul>
		</section>
	);
}

/** The change is suggested already, by somebody else or by the player. */
function SameChange({ id, isMine }: { id: string; isMine: boolean }) {
	return (
		<p className="rounded-lg bg-warning/15 px-3 py-2 text-sm" role="status">
			{isMine ? "You" : "Somebody"} suggested this change already.{" "}
			<Link className="underline" href={suggestionHref(id)}>
				Open {isMine ? "your" : "that"} suggestion
			</Link>
		</p>
	);
}

/** What is still missing before it can go to votes; null when nothing is. */
function missing(
	list: BalanceListId,
	change: { isChanged: boolean; isValid: boolean; reason: string }
): string | null {
	if (!change.isValid) {
		return isTextList(list)
			? "Fix the text marked in red first."
			: "Fix the value marked in red first.";
	}
	if (!change.isChanged) {
		return isTextList(list)
			? "Change the text first."
			: "Change at least one stat first.";
	}
	return change.reason.trim() === "" ? "Say why it should change." : null;
}

/** The boxes, old and new of the picked weapon, the reason and the button. */
function Suggestion({
	list,
	version,
	weapon,
}: {
	list: BalanceListId;
	version: number;
	weapon: BalanceWeapon;
}) {
	const router = useRouter();
	const closeDialog = useCloseDialog();
	const bans = isBanList(list);
	const { attributes: now, id, name } = weapon;
	const [edited, setEdited] = useState<BalanceAttribute[] | null>(null);
	const [reason, setReason] = useState("");
	const others = useOthers(list, id);
	const rows = bans ? flipBan(now) : (edited ?? now);
	const { data: me } = useMe();
	const [startedFrom] = useState(() => draftVersion(now));
	const clearDraft = useKeptDraft(
		draftKey("balance-suggestion", me?.user.id, `${list}:${id}:${startedFrom}`),
		{ reason, rows },
		(kept) => {
			setReason(kept.reason);
			setEdited(bans || sameAttributes(kept.rows, now) ? null : kept.rows);
		}
	);
	const after = tidyDraft(list, rows);
	const isChanged = !sameAttributes(now, after);
	const key = suggestionKey(id, now, after);
	const same = isChanged
		? others.data?.find(
				(item) => suggestionKey(id, item.before, item.after) === key
			)
		: undefined;
	// Sent before, and the answer got lost (#5334).
	const isMine = same !== undefined && same.author.id === me?.user.id;
	const todo = missing(list, {
		isChanged,
		isValid: bans || balanceProblems(list, after, now).length === 0,
		reason,
	});
	const attempt = useKeptAttempt(
		draftKey("balance-suggestion-sent", me?.user.id, `${list}:${id}`)
	);
	const suggest = useMutation({
		mutationFn: () => {
			const body = {
				attributes: after,
				base: version,
				id,
				reason: reason.trim(),
			};
			return attempt.send(body, (init) =>
				api.post<BalanceSuggestion>(
					`/api/balance/${list}/suggestions`,
					body,
					init
				)
			);
		},
		onError: (error) => {
			toast.error(sendProblem(error));
			// New live values, or the same change by somebody else.
			router.refresh();
			others.refetch().catch(() => undefined);
		},
		onSuccess: () => {
			clearDraft();
			toast.success("Your suggestion is open to votes.");
			// Back to the list, with the new vote in it.
			if (closeDialog) {
				closeDialog({ refresh: true });
			} else {
				router.push(votesHref(list));
			}
		},
	});
	useDialogGuard({
		busy: suggest.isPending,
		dirty: !isMine && (edited !== null || reason.trim() !== ""),
	});
	return (
		<ChangeLayout
			after={bans ? after : draftPreview(list, rows, now)}
			id={id}
			live={now}
			name={name}
		>
			<section className="space-y-5 rounded-xl bg-card p-4">
				{bans ? null : (
					<div className="space-y-2">
						<h2 className="font-semibold">
							{isTextList(list) ? "Write the new text" : "Change its stats"}
						</h2>
						<BalanceFields
							list={list}
							live={now}
							onChange={setEdited}
							rows={rows}
						/>
					</div>
				)}
				<ReasonField onChange={setReason} value={reason} />
				{same ? <SameChange id={same.id} isMine={isMine} /> : null}
				<SendError error={isMine ? null : suggest.error} say={sendProblem} />
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<Button
						aria-describedby={todo ? "balance-todo" : undefined}
						busy={suggest.isPending}
						className="max-sm:w-full"
						disabled={Boolean(same) || todo !== null}
						onClick={() => suggest.mutate()}
					>
						Open it to votes
					</Button>
					{todo ? (
						<p className="text-muted-foreground text-sm" id="balance-todo">
							{todo}
						</p>
					) : null}
				</div>
			</section>
			{others.data?.length ? (
				<Others items={others.data} list={list} same={same} />
			) : null}
		</ChangeLayout>
	);
}

/** The way through the page, before anything is picked. */
function Steps({ list, onPick }: { list: BalanceListId; onPick: () => void }) {
	const item = listItem(list);
	const change = isTextList(list)
		? "Write the text the way it should be. The old one stays beside it."
		: "Change its stats. You see before and after while you type.";
	const steps = [
		`Pick the ${item} you want to change.`,
		isBanList(list) ? "Check if it gets banned or allowed again." : change,
		"Say why, and open it to votes.",
	];
	return (
		<section className="grid gap-5 rounded-xl bg-card p-5 sm:p-8">
			<ol className="grid gap-4 sm:grid-cols-3 sm:gap-6">
				{steps.map((step, at) => (
					<li className="flex gap-3 sm:flex-col" key={step}>
						<span
							aria-hidden
							className="grid size-8 shrink-0 place-items-center rounded-full bg-primary font-semibold text-primary-foreground tabular-nums"
						>
							{at + 1}
						</span>
						<p className="self-center sm:self-start">{step}</p>
					</li>
				))}
			</ol>
			<Button className="sm:justify-self-start" onClick={onPick} size="lg">
				<SearchIcon data-icon="inline-start" />
				Pick a {item}
			</Button>
		</section>
	);
}

export function SuggestForm({
	list,
	live,
	weaponId,
}: {
	list: BalanceListId;
	live: BalanceLive;
	/** The weapon to start with. */
	weaponId: string | null;
}) {
	const router = useRouter();
	const item = listItem(list);
	const weapons = useMemo(
		() => balanceWeapons(list, live.changes),
		[list, live.changes]
	);
	const [picked, setPicked] = useState(weaponId);
	const [picking, setPicking] = useState(false);
	const index = useMemo(
		() =>
			searchIndex(weapons, ({ attributes, keys, name }) => ({
				label: name,
				name,
				words: [
					...keys,
					// "−10%" on the page, "-10%" on a keyboard.
					...attributes.flatMap((row) => [
						row.name,
						statWords(row).replaceAll("−", "-"),
					]),
				].join(" "),
			})),
		[weapons]
	);
	const toRow = useMemo(() => rowOf(list), [list]);
	const weapon = weapons.find(({ id }) => id === picked);
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2">
				<BalanceListSelect
					list={list}
					onPick={(next) =>
						router.replace(suggestHref(next), { scroll: false })
					}
				/>
				{weapon ? (
					<Button onClick={() => setPicking(true)} variant="outline">
						Pick another {item}
					</Button>
				) : null}
			</div>
			{weapon ? (
				<Suggestion
					key={weapon.id}
					list={list}
					version={live.version}
					weapon={weapon}
				/>
			) : (
				<Steps list={list} onPick={() => setPicking(true)} />
			)}
			{picking ? (
				<SearchPicker
					{...pickWords(list)}
					iconOf={iconOf}
					index={index}
					onOpenChange={setPicking}
					onPick={({ id }) => setPicked(id)}
					open
					rowOf={toRow}
					title={`Pick a ${item}`}
				/>
			) : null}
		</div>
	);
}
