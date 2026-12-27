// Game settings (#downloads/game-settings, #844): common TF2 settings as
// switches, sliders and lists. Every change is saved at once, in a config of
// the launcher's own that PLAY starts TF2 with.
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Skeleton } from "@hype/ui/components/skeleton";
import { FolderIcon, RotateCcwIcon, SettingsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { BackLink } from "../components/download-frame";
import { DlButton } from "../components/download-item";
import { GameSettingRow } from "../components/game-setting-row";
import { LoadError } from "../components/load-error";
import { NewIn } from "../components/new-setting";
import { PageBody } from "../components/page";
import { GAME_SETTINGS, inGroups } from "../lib/game-settings";
import { goTo } from "../lib/nav-history";
import { GAME_MARKS, markOfGameSetting } from "../lib/setting-dates";
import { errorCode } from "../lib/tauri";
import { useGameSettings, useUndoGameSettings } from "../lib/use-game-settings";
import { useAbsentRows } from "../lib/use-new-settings";
import { useTf2Folder } from "../lib/use-tf2-folder";

const SKELETONS = ["a", "b", "c"];

/** Something the player has to do first, with the button that does it. */
function Notice({
	action,
	children,
	title,
}: {
	action: ReactNode;
	children: ReactNode;
	title: string;
}) {
	return (
		<Alert
			className="mb-4 rounded-2xl border-0 bg-card"
			role="alert"
			variant="destructive"
		>
			<AlertTitle>{title}</AlertTitle>
			<AlertDescription>
				<p>{children}</p>
				{action}
			</AlertDescription>
		</Alert>
	);
}

function NoTf2() {
	const folder = useTf2Folder();
	return (
		<Notice
			action={
				<DlButton
					disabled={folder.saving}
					icon={<FolderIcon />}
					label="Choose TF2 folder"
					onClick={folder.choose}
				/>
			}
			title="TF2 not found"
		>
			Choose your Team Fortress 2 folder to change its settings.
		</Notice>
	);
}

function Settings() {
	const query = useGameSettings();
	const { data, error } = query;
	// The folder was lost since: what was read before counts no more.
	if (errorCode(error) === "TF2_NOT_FOUND") {
		return <NoTf2 />;
	}
	if (!data) {
		return error ? (
			<LoadError error={error} query={query} title="Settings didn't load" />
		) : (
			<div aria-busy="true" className="grid gap-4">
				{SKELETONS.map((id) => (
					<Skeleton className="h-56 rounded-[20px]" key={id} />
				))}
			</div>
		);
	}
	return (
		<>
			{data.tooLong ? (
				<Notice
					action={
						<DlButton
							icon={<SettingsIcon />}
							label="Open settings"
							onClick={() => goTo("settings")}
						/>
					}
					title="Your launch options are too long"
				>
					There is no room left for these settings, so PLAY starts TF2 without
					them. Make your launch options shorter.
				</Notice>
			) : null}
			<div className="grid gap-4">
				{inGroups(data.settings).map(({ id, settings, title }) => (
					<section
						aria-labelledby={`game-settings-${id}`}
						className="dl-panel"
						key={id}
					>
						<header className="mb-1 flex items-center gap-2">
							<h2 className="!mb-0" id={`game-settings-${id}`}>
								{title}
							</h2>
							<NewIn
								ids={settings.map((one) => markOfGameSetting(one.id) ?? "")}
							/>
						</header>
						{settings.map((setting) => (
							<GameSettingRow key={setting.id} setting={setting} />
						))}
					</section>
				))}
			</div>
		</>
	);
}

function UndoAll() {
	const { data } = useGameSettings();
	const undo = useUndoGameSettings("All settings are back to what they were.");
	return (
		<DlButton
			busy={undo.isPending}
			disabled={!data?.settings.some((s) => s.changed)}
			icon={<RotateCcwIcon />}
			label="Undo all"
			onClick={() => undo.mutate({})}
		/>
	);
}

export function GameSettingsPage({ onBack }: { onBack: () => void }) {
	useAbsentRows(GAME_MARKS);
	return (
		<PageBody className="dl-page pt-6">
			<BackLink onBack={onBack} />
			<header className="dl-top !mb-4">
				<div className="flex-1">
					<h1 className="dl-title">{GAME_SETTINGS.name}</h1>
					<p className="mt-1 text-muted-foreground text-sm">
						Saved at once. TF2 uses them the next time you press PLAY.
					</p>
				</div>
				<UndoAll />
			</header>
			<Settings />
		</PageBody>
	);
}
