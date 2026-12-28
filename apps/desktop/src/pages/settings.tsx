import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Separator } from "@hype/ui/components/separator";
import { Switch } from "@hype/ui/components/switch";
import {
	FolderSearchIcon,
	PanelLeftIcon,
	PowerIcon,
	RotateCcwIcon,
	ScrollTextIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AccountNote } from "../components/account-note";
import { ChatPrefixRow } from "../components/chat-prefix-row";
import { IdleModeRow } from "../components/idle-mode";
import { LicensesDialog } from "../components/licenses-dialog";
import { NoticeSettingsSection } from "../components/notice-settings";
import { Dot, PageBody, PageHeader } from "../components/page";
import { SeasonNote, SeasonPreview } from "../components/season-settings";
import {
	ConcurrencySlider,
	Row,
	rowIds,
	SectionTitle,
	UpdateAction,
} from "../components/settings-rows";
import { useSettingsSearch } from "../components/settings-search";
import { ThemePill } from "../components/theme-choice";
import { useChooseFlair } from "../lib/account-flair";
import { keepOnPc } from "../lib/account-settings";
import { setLite, useLiteMode } from "../lib/lite";
import { setCustomising } from "../lib/nav-layout-store";
import {
	type NoticeSettings,
	noticeRowShown,
	noticesHere,
} from "../lib/notice-settings";
import { useNoticeSettings } from "../lib/notices";
import { useOthersFlair } from "../lib/others-flair";
import {
	keys,
	useAccount,
	useAppInfo,
	useCommand,
	useGame,
	useSettings,
} from "../lib/queries";
import { setSeasonalEffects, useSeasonalEffects } from "../lib/season-effects";
import { SETTING_MARKS } from "../lib/setting-dates";
import { SETTINGS, type SettingKey } from "../lib/settings-index";
import { errorMessage, pickFolder } from "../lib/tauri";
import type { PcSetting } from "../lib/types";
import { updateDescription, useUpdateStatus } from "../lib/updates";
import { useChatPrefix } from "../lib/use-chat-prefix";
import { useAbsentRows } from "../lib/use-new-settings";

/**
 * One column up to 64rem of page width; beyond it Game to Notifications sit on
 * the left and App on the right, so rows never stretch across the window.
 * The search in the header stands in for both while something is typed.
 */
export function SettingsPage() {
	const settings = useSettings();
	const game = useGame();
	const info = useAppInfo();
	const signedIn = Boolean(useAccount().data);
	const update = useCommand(
		"update_settings",
		[keys.settings, keys.game, keys.content, keys.custom],
		{
			success: () => "Settings saved",
		}
	);
	const openLogs = useCommand("open_logs_dir");
	const quit = useCommand("quit_app");
	const updates = useUpdateStatus();
	const effects = useSeasonalEffects();
	const othersFlair = useOthersFlair();
	const chooseFlair = useChooseFlair();
	const [launchOptions, setLaunchOptions] = useState("");
	const s = settings.data;
	const g = game.data;
	// One by one: a change elsewhere must not undo what is being typed.
	const savedOptions = s?.launchOptions;

	useEffect(() => {
		if (savedOptions !== undefined) {
			setLaunchOptions(savedOptions);
		}
	}, [savedOptions]);

	const twoInstalls = Boolean(g?.install && g.candidates.length > 1);
	const portable = Boolean(info.data?.portable);
	const notices = useNoticeSettings();
	const here = noticesHere(portable, s?.windowsNotifications);
	const chatPrefix = useChatPrefix();
	useAbsentRows(SETTING_MARKS);
	const search = useShownSearch({
		here,
		notices,
		portable,
		prefix: chatPrefix.prefix !== undefined,
		twoInstalls,
	});

	const accountNote = (key: PcSetting, label: string) =>
		s && signedIn ? (
			<AccountNote
				disabled={update.isPending}
				kept={s.thisPcOnly?.includes(key) ?? false}
				label={label}
				onKeep={(keep) =>
					update.mutate({
						patch: { thisPcOnly: keepOnPc(s.thisPcOnly, key, keep) },
					})
				}
			/>
		) : null;

	const chooseFolder = async () => {
		const path = await pickFolder(
			"Select your Team Fortress 2 folder",
			game.data?.pickFrom
		);
		if (path) {
			update.mutate({ patch: { tf2Path: path } });
		}
	};

	return (
		<>
			<PageHeader actions={search.box} title="Settings" />
			<PageBody className="grid @5xl:grid-cols-2 content-start gap-x-12">
				{search.results}
				<section aria-labelledby="settings-game" hidden={search.searching}>
					<SectionTitle group="Game" id="settings-game">
						Game
					</SectionTitle>
					<Row
						description={<FolderNote game={g} problem={game.error} />}
						setting="tf2-folder"
					>
						{g?.install ? (
							<Badge variant="secondary">
								<Dot tone="ok" />
								{g.install.source === "manual" ? "Manual" : "Detected"}
							</Badge>
						) : (
							<Badge variant="destructive">Not found</Badge>
						)}
						{s?.tf2Path ? (
							<Button
								onClick={() => update.mutate({ patch: { tf2Path: null } })}
								size="icon"
								title="Use auto-detection"
								variant="ghost"
							>
								<RotateCcwIcon />
							</Button>
						) : null}
						<Button onClick={chooseFolder} variant="outline">
							<FolderSearchIcon data-icon="inline-start" />
							Choose…
						</Button>
					</Row>
					{g?.install && twoInstalls ? (
						<Row id="tf2-install" setting="tf2-install">
							<OptionSelect
								className="w-72"
								disabled={update.isPending}
								id="tf2-install"
								onValueChange={(path) =>
									update.mutate({ patch: { tf2Path: path } })
								}
								options={g.candidates.map(({ bottle, path }) => ({
									label: bottle ?? path,
									title: path,
									value: path,
								}))}
								placeholder="A folder you chose"
								value={g.install.gameDir}
							/>
						</Row>
					) : null}
					{g && g.steamRoots.length > 0 ? (
						<p className="-mt-2 break-words pb-4 text-muted-foreground text-xs">
							Steam: {g.steamRoots.join(", ")} · {g.libraries.length}{" "}
							{g.libraries.length === 1 ? "library" : "libraries"}
						</p>
					) : null}
					<Separator />
					<Row
						description={
							<>
								{SETTINGS["launch-options"].description}
								{accountNote("launchOptions", "Launch options")}
							</>
						}
						id="launch-options"
						setting="launch-options"
					>
						<Input
							aria-label="Launch options"
							className="w-72"
							id="launch-options"
							onChange={(e) => setLaunchOptions(e.target.value)}
							placeholder="-novid -high"
							value={launchOptions}
						/>
						<Button
							className="min-w-24"
							disabled={!s || launchOptions === s.launchOptions}
							onClick={() => update.mutate({ patch: { launchOptions } })}
							variant="outline"
						>
							Save
						</Button>
					</Row>
					<Separator />
					<IdleModeRow />
					<Separator />
					<ChatPrefixRow {...chatPrefix} />

					<SectionTitle
						className="mt-6"
						group="Downloads"
						id="settings-content"
					>
						Downloads
					</SectionTitle>
					<Row
						description={
							<>
								{SETTINGS["auto-update"].description}
								{accountNote("autoUpdateContent", "Auto-update content")}
							</>
						}
						id="auto-update"
						setting="auto-update"
					>
						<Switch
							aria-labelledby={rowIds("auto-update").label}
							checked={s?.autoUpdateContent ?? false}
							id="auto-update"
							onCheckedChange={(v) =>
								update.mutate({ patch: { autoUpdateContent: v } })
							}
						/>
					</Row>
					<Separator />
					<Row setting="concurrency">
						<ConcurrencySlider
							disabled={!s}
							onChange={(concurrency) =>
								update.mutate({ patch: { concurrency } })
							}
							value={s?.concurrency ?? 1}
						/>
					</Row>
					<Separator />

					<NoticeSettingsSection
						here={here}
						onHere={(on) =>
							update.mutate({ patch: { windowsNotifications: on } })
						}
						settings={notices}
					/>
				</section>
				<section aria-labelledby="settings-app" hidden={search.searching}>
					<SectionTitle
						className="@5xl:mt-0 mt-6"
						group="App"
						id="settings-app"
					>
						App
					</SectionTitle>
					<Row
						description={
							signedIn
								? `${SETTINGS.theme.description} Saved to your titan.tf account.`
								: undefined
						}
						id="theme"
						setting="theme"
					>
						<ThemePill id="theme" labelledBy={rowIds("theme").label} />
					</Row>
					<Separator />
					<LiteRow />
					<Separator />
					<Row id="close-to-tray" setting="close-to-tray">
						<Switch
							aria-labelledby={rowIds("close-to-tray").label}
							checked={s?.closeToTray ?? false}
							id="close-to-tray"
							onCheckedChange={(v) =>
								update.mutate({ patch: { closeToTray: v } })
							}
						/>
					</Row>
					<Separator />
					<LinkHandlerRow
						checked={Boolean(s?.linkHandler)}
						onChange={(v) => update.mutate({ patch: { linkHandler: v } })}
						portable={portable}
					/>
					<Row setting="sidebar">
						<Button onClick={() => setCustomising(true)} variant="outline">
							<PanelLeftIcon data-icon="inline-start" />
							Customise sidebar
						</Button>
					</Row>
					<Separator />
					<Row id="others-flair" setting="others-flair">
						<Switch
							aria-labelledby={rowIds("others-flair").label}
							checked={othersFlair}
							id="others-flair"
							onCheckedChange={chooseFlair}
						/>
					</Row>
					<Separator />
					<Row
						description={<SeasonNote />}
						id="seasonal-effects"
						setting="seasonal-effects"
					>
						<Switch
							aria-labelledby={rowIds("seasonal-effects").label}
							checked={effects.enabled}
							id="seasonal-effects"
							onCheckedChange={setSeasonalEffects}
						/>
					</Row>
					<Separator />
					<Row id="season-preview" setting="season-preview">
						<SeasonPreview id="season-preview" />
					</Row>
					<Separator />
					<Row
						description={updateDescription(updates.data, info.data)}
						setting="updates"
					>
						<UpdateAction />
					</Row>
					<Separator />
					<Row
						description={
							<span className="font-mono">{info.data?.logDir ?? ""}</span>
						}
						setting="logs"
					>
						<Button
							onClick={() => openLogs.mutate(undefined)}
							variant="outline"
						>
							<ScrollTextIcon data-icon="inline-start" />
							Open logs
						</Button>
					</Row>
					<Separator />
					<Row setting="licenses">
						<LicensesDialog />
					</Row>
					<Separator />
					<Row setting="quit">
						<Button onClick={() => quit.mutate(undefined)} variant="outline">
							<PowerIcon data-icon="inline-start" />
							Quit
						</Button>
					</Row>
				</section>
			</PageBody>
		</>
	);
}

const LITE_OPTIONS = [
	{ label: "Auto", value: "auto" },
	{ label: "On", value: "on" },
	{ label: "Off", value: "off" },
] as const;

/** Auto, On or Off, and what Auto chose for this PC. */
function LiteRow() {
	const { mode, on } = useLiteMode();
	const now = on ? "On now, because this PC looks slow." : "Off now.";
	return (
		<Row
			description={
				mode === "auto" ? `${SETTINGS.lite.description} ${now}` : undefined
			}
			id="lite"
			setting="lite"
		>
			<OptionSelect
				className="w-32"
				id="lite"
				onValueChange={setLite}
				options={LITE_OPTIONS}
				value={mode}
			/>
		</Row>
	);
}

/** Where TF2 was found, or why it was not. */
function FolderNote({
	game,
	problem,
}: {
	game: ReturnType<typeof useGame>["data"];
	problem: unknown;
}) {
	if (!game?.install) {
		return game?.error ?? (problem ? errorMessage(problem) : "Detecting…");
	}
	return (
		<>
			{game.bottle ? (
				<span className="mb-1 block">Found in {game.bottle}</span>
			) : null}
			<span className="selectable break-words font-mono">
				{game.install.gameDir}
			</span>
		</>
	);
}

/** The settings search, without rows this launcher does not have. */
function useShownSearch({
	here,
	notices,
	portable,
	prefix,
	twoInstalls,
}: {
	here: boolean | null;
	notices: NoticeSettings | undefined;
	portable: boolean;
	prefix: boolean;
	twoInstalls: boolean;
}) {
	const shown = useCallback(
		(key: SettingKey) =>
			(key !== "tf2-install" || twoInstalls) &&
			(key !== "link-handler" || portable) &&
			(key !== "chat-prefix" || prefix) &&
			noticeRowShown(key, notices, here),
		[twoInstalls, portable, prefix, notices, here]
	);
	return useSettingsSearch(shown);
}

/** Portable launcher only (#961): opens `titan-desktop://` links. */
function LinkHandlerRow({
	checked,
	onChange,
	portable,
}: {
	checked: boolean;
	onChange: (value: boolean) => void;
	portable: boolean;
}) {
	if (!portable) {
		return null;
	}
	return (
		<>
			<Row id="link-handler" setting="link-handler">
				<Switch
					aria-labelledby={rowIds("link-handler").label}
					checked={checked}
					id="link-handler"
					onCheckedChange={onChange}
				/>
			</Row>
			<Separator />
		</>
	);
}
