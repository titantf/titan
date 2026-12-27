// The TF2 tools in Downloads (#844): what the launcher does for TF2 itself,
// next to the packs and mods it installs.
import { ArrowRightIcon, SlidersHorizontalIcon } from "lucide-react";

import {
	GAME_SETTINGS,
	GAME_SETTINGS_ITEM,
	matchesGameSettings,
} from "../lib/game-settings";
import { matchesKeyPrice } from "../lib/key-price";
import { GAME_MARKS } from "../lib/setting-dates";
import { matchesSounds } from "../lib/sounds";
import { useNewSettings } from "../lib/use-new-settings";
import type { ViewMode } from "../lib/view-mode";
import { DlButton, DownloadItem } from "./download-item";
import { DownloadsSection } from "./downloads-head";
import { KeyPriceCard } from "./key-price-card";
import { WayMark } from "./new-setting";
import { SoundsItem } from "./sounds-item";

function GameSettingsItem({
	onOpen,
	view,
}: {
	onOpen: () => void;
	view: ViewMode;
}) {
	const { description, meta, name } = GAME_SETTINGS;
	const all = useNewSettings();
	const fresh = GAME_MARKS.some(({ id }) => all.has(id));
	return (
		<DownloadItem
			action={
				<DlButton
					icon={<ArrowRightIcon />}
					iconOnly={view === "compact"}
					label="Open"
					name={`${name}: open`}
					onClick={onOpen}
				/>
			}
			art={null}
			description={description}
			icon={<SlidersHorizontalIcon />}
			mark={
				<WayMark className="ml-2 align-middle" way={fresh ? "itself" : null} />
			}
			meta={meta}
			name={name}
			onOpen={onOpen}
			team="blu"
			view={view}
		/>
	);
}

export function Tf2Tools({
	onOpen,
	search,
	view,
}: {
	onOpen: (item: string) => void;
	search: string;
	view: ViewMode;
}) {
	return (
		<DownloadsSection
			blurb="Settings, sounds and trading prices"
			title="TF2 tools"
			view={view}
		>
			{matchesGameSettings(search) ? (
				<GameSettingsItem
					onOpen={() => onOpen(GAME_SETTINGS_ITEM)}
					view={view}
				/>
			) : null}
			{matchesKeyPrice(search) ? <KeyPriceCard /> : null}
			{matchesSounds(search) ? (
				<SoundsItem onOpen={onOpen} view={view} />
			) : null}
		</DownloadsSection>
	);
}
