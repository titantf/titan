"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useFormErrors } from "@/hooks/use-form-errors";
import { changedFields } from "@/lib/changed-fields";
import { toast } from "@/lib/toast";

import { errorMessage } from "../shared";
import { SimpleSelect } from "../simple-select";
import {
	CAP_MAX,
	CAP_MIN,
	DEFAULT_CAP,
	DEFAULT_INTERVAL,
	draftErrors,
	draftOf,
	feedUrlError,
	INTERVALS,
	intervalLabel,
	NAME_MAX,
	sameFeedUrl,
} from "./feed-health";
import { FeedPictureField } from "./feed-picture-field";
import { FeedTestPanel, type TestState } from "./feed-test-panel";
import { FeedUrlField } from "./feed-url-field";
import type { FeedsSource } from "./feeds-source";
import type { AdminFeed, FeedDraft } from "./types";

const EMPTY: FeedDraft = {
	dailyCap: DEFAULT_CAP,
	intervalMinutes: DEFAULT_INTERVAL,
	name: "",
	picture: null,
	url: "",
};

const INTERVAL_OPTIONS = INTERVALS.map((minutes) => ({
	label: intervalLabel(minutes),
	value: String(minutes),
}));

function FeedForm({
	feed,
	others,
	source,
	onClose,
	onChanged,
}: {
	feed: AdminFeed | null;
	others: { name: string; url: string }[];
	source: FeedsSource;
	onClose: () => void;
	/** Something was saved or logged: the page reloads its list. */
	onChanged: () => void;
}) {
	const id = useId();
	const ids = { cap: `${id}-cap`, name: `${id}-name`, url: `${id}-url` };
	const [draft, setDraft] = useState<FeedDraft>(feed ? draftOf(feed) : EMPTY);
	const [cap, setCap] = useState(String(draft.dailyCap));
	const [test, setTest] = useState<TestState>({ status: "idle" });
	/** Why the address cannot be tested, shown under the field. */
	const [urlProblem, setUrlProblem] = useState<string | null>(null);
	const form = useFormErrors();
	const set = (change: Partial<FeedDraft>) =>
		setDraft((d) => ({ ...d, ...change }));
	const final: FeedDraft = { ...draft, dailyCap: Number(cap) };

	const passed = test.status === "done" && test.result.ok ? test.result : null;
	const testedUrl = test.status === "done" ? test.url : "";
	// A new feed, or a new address, has to pass a test before it is saved.
	const needsTest = !(feed && sameFeedUrl(feed.url, draft.url));
	const tested = Boolean(passed) && sameFeedUrl(testedUrl, draft.url);

	const runTest = useMutation({
		mutationFn: (url: string) => source.test(url),
		onError: (error) =>
			setTest({ message: errorMessage(error), status: "error" }),
		onMutate: (url) => setTest({ status: "pending", url }),
		onSuccess: (result, url) => {
			setTest({ result, status: "done", url });
			// A test writes a log line too.
			onChanged();
			if (result.ok && !draft.name.trim()) {
				set({ name: result.feedTitle.slice(0, NAME_MAX) });
			}
		},
	});
	const upload = useMutation({
		mutationFn: (file: File) => source.uploadPicture(file),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (picture) => set({ picture }),
	});
	const save = useMutation({
		mutationFn: () =>
			feed
				? source.update(feed.id, changedFields(final, draftOf(feed)))
				: source.create(final),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (saved) => {
			toast.success(
				feed
					? `Saved ${saved.bot.name}`
					: `Added ${saved.bot.name}. It posts the next new item.`
			);
			onChanged();
			onClose();
		},
	});

	const startTest = () => {
		const problem = feedUrlError(draft.url, others);
		form.clear(ids.url);
		setUrlProblem(problem);
		if (!problem) {
			runTest.mutate(draft.url.trim());
		}
	};

	return (
		<form
			className="space-y-5"
			noValidate
			onSubmit={form.onSubmit(
				() => save.mutate(),
				() => {
					setUrlProblem(null);
					const errors = draftErrors(final, others);
					let untested: string | null = null;
					if (needsTest && !tested) {
						untested =
							test.status === "done" && sameFeedUrl(testedUrl, draft.url)
								? "This feed did not pass its test. Fix the address and test again."
								: "Test this feed first. It has to pass before you can save.";
					}
					return {
						[ids.cap]: errors.dailyCap,
						[ids.name]: errors.name,
						[ids.url]: errors.url ?? untested,
					};
				}
			)}
		>
			<DialogHeader>
				<DialogTitle>
					{feed ? `Edit ${feed.bot.name}` : "Add a feed"}
				</DialogTitle>
				<DialogDescription>
					The bot posts each new item of this RSS or Atom feed to the Activity
					feed, marked News bot.
				</DialogDescription>
			</DialogHeader>
			<FeedUrlField
				error={
					urlProblem ? (
						<FieldError id={`${ids.url}-problem`}>{urlProblem}</FieldError>
					) : (
						form.error(ids.url)
					)
				}
				id={ids.url}
				invalid={
					urlProblem
						? {
								"aria-describedby": `${ids.url}-problem`,
								"aria-invalid": true,
							}
						: form.invalid(ids.url)
				}
				onChange={(url) => {
					set({ url });
					form.clear(ids.url);
					setUrlProblem(null);
				}}
				onTest={startTest}
				testing={runTest.isPending}
				value={draft.url}
			/>
			<FeedTestPanel bot={draft} state={test} />
			<Field>
				<FieldLabel htmlFor={ids.name}>Name</FieldLabel>
				<Input
					id={ids.name}
					maxLength={NAME_MAX}
					onChange={(e) => {
						set({ name: e.target.value });
						form.clear(ids.name);
					}}
					placeholder="Shown as the bot's name on its posts"
					required
					value={draft.name}
					{...form.invalid(ids.name)}
				/>
				{form.error(ids.name)}
			</Field>
			<FeedPictureField
				feedPicture={passed?.feedPicture ?? null}
				onChange={(picture) => set({ picture })}
				onUpload={(file) => upload.mutate(file)}
				picture={draft.picture}
				uploading={upload.isPending}
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor={`${id}-every`}>Check for new items</FieldLabel>
					<SimpleSelect
						id={`${id}-every`}
						onChange={(value) => set({ intervalMinutes: Number(value) })}
						options={INTERVAL_OPTIONS}
						value={String(draft.intervalMinutes)}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={ids.cap}>Most posts a day</FieldLabel>
					<Input
						id={ids.cap}
						inputMode="numeric"
						max={CAP_MAX}
						min={CAP_MIN}
						onChange={(e) => {
							setCap(e.target.value);
							form.clear(ids.cap);
						}}
						required
						type="number"
						value={cap}
						{...form.invalid(ids.cap)}
					/>
					{form.error(ids.cap)}
					<FieldDescription>
						Items over the cap are skipped, not posted the next day.
					</FieldDescription>
				</Field>
			</div>
			<DialogFooter className="gap-3 sm:items-center">
				<p className="mr-auto text-muted-foreground text-xs">
					{feed ? "This change" : "Adding a feed"} is written to the staff audit
					log.
				</p>
				<Button onClick={onClose} type="button" variant="outline">
					Cancel
				</Button>
				{/* Saved now, the feed would keep the picture it had. */}
				<Button busy={save.isPending} disabled={upload.isPending} type="submit">
					{feed ? "Save changes" : "Add feed"}
				</Button>
			</DialogFooter>
		</form>
	);
}

/** Add a feed, or edit one (`feed`). The form resets every time it opens. */
export function FeedFormDialog({
	open,
	onOpenChange,
	feed,
	others,
	source,
	onChanged,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	feed: AdminFeed | null;
	/** The other feeds, to refuse a second copy of an address or a name. */
	others: { name: string; url: string }[];
	source: FeedsSource;
	onChanged: () => void;
}) {
	// A fresh form for every opening; the old one stays while the dialog fades.
	const [seen, setSeen] = useState({ open, session: 0 });
	let { session } = seen;
	if (seen.open !== open) {
		session = open ? session + 1 : session;
		setSeen({ open, session });
	}
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<FeedForm
					feed={feed}
					key={session}
					onChanged={onChanged}
					onClose={() => onOpenChange(false)}
					others={others}
					source={source}
				/>
			</DialogContent>
		</Dialog>
	);
}
