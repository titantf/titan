// Settings > Notifications (#1532): Windows notifications of the launcher.
// The switches are the ones on titan.tf (Settings > General > Notifications),
// so a change here counts there too. Only shown when signed in on a PC that
// can show them.
import { Label } from "@hype/ui/components/label";
import { Separator } from "@hype/ui/components/separator";
import { Switch } from "@hype/ui/components/switch";
import { cn } from "cn";

import {
	type NoticePatch,
	type NoticeSettings,
	noticesOn,
	withNoticePatch,
} from "../lib/notice-settings";
import {
	CATEGORY_ORDER,
	categoryOf,
	TILE,
	tileStyle,
} from "../lib/notification-categories";
import { keys, useCommand } from "../lib/queries";
import { SETTINGS } from "../lib/settings-index";
import { Row, rowIds, SectionTitle } from "./settings-rows";

type Save = (patch: NoticePatch) => void;

export function NoticeSettingsSection({
	here,
	onHere,
	settings,
}: {
	/** The portable launcher's own switch; null when installed. */
	here: boolean | null;
	onHere: (on: boolean) => void;
	settings: NoticeSettings | undefined;
}) {
	const save = useCommand("save_notice_settings", [keys.noticeSettings], {
		success: () => "Settings saved",
	});
	if (!settings?.available) {
		return null;
	}
	const now = withNoticePatch(
		settings,
		save.isPending ? save.variables.patch : undefined
	);
	const change: Save = (patch) => save.mutate({ patch });
	const on = noticesOn(now, here);
	const setOn = (next: boolean) => {
		if (here !== null) {
			onHere(next);
		}
		// Off on a portable launcher is for this folder only, not the account.
		if (here === null || (next && !now.launcher)) {
			change({ launcher: next });
		}
	};
	return (
		<>
			<SectionTitle
				className="mt-6"
				group="Notifications"
				id="settings-notices"
			>
				Notifications
			</SectionTitle>
			<Row
				description={
					<>
						{SETTINGS.notices.description}
						{here === null
							? null
							: " Windows keeps a registry entry for this portable launcher while it is on."}
						{on && now.blocked ? (
							<span className="mt-1 block text-foreground" role="status">
								Windows is blocking them. Turn on Titan Launcher in Windows
								Settings, System, Notifications.
							</span>
						) : null}
					</>
				}
				id="notices"
				setting="notices"
			>
				<Switch
					aria-labelledby={rowIds("notices").label}
					checked={on}
					disabled={save.isPending}
					id="notices"
					onCheckedChange={setOn}
				/>
			</Row>
			<Separator />
			{on ? (
				<Details disabled={save.isPending} onChange={change} settings={now} />
			) : null}
		</>
	);
}

/** What only counts while they are on. */
function Details({
	disabled,
	onChange,
	settings,
}: {
	disabled: boolean;
	onChange: Save;
	settings: NoticeSettings;
}) {
	return (
		<>
			<Row id="notices-quiet" setting="notices-quiet">
				<Switch
					aria-labelledby={rowIds("notices-quiet").label}
					checked={settings.quietInGame}
					disabled={disabled}
					id="notices-quiet"
					onCheckedChange={(quietInGame) => onChange({ quietInGame })}
				/>
			</Row>
			<Separator />
			<Row id="notices-text" setting="notices-text">
				<Switch
					aria-labelledby={rowIds("notices-text").label}
					checked={settings.showPrivateText}
					disabled={disabled}
					id="notices-text"
					onCheckedChange={(showPrivateText) => onChange({ showPrivateText })}
				/>
			</Row>
			<Separator />
			<Row setting="notices-kinds">{null}</Row>
			<Kinds disabled={disabled} onChange={onChange} settings={settings} />
			<Separator />
		</>
	);
}

/** One switch per category, with the bell's icon. */
function Kinds({
	disabled,
	onChange,
	settings,
}: {
	disabled: boolean;
	onChange: Save;
	settings: NoticeSettings;
}) {
	const kinds = CATEGORY_ORDER.filter((key) => key in settings.categories);
	return (
		<ul
			aria-label={SETTINGS["notices-kinds"].label}
			className="grid grid-cols-2 gap-x-8 gap-y-3 pb-4"
		>
			{kinds.map((key) => {
				const { hue, icon: Icon, label } = categoryOf(key);
				const ids = rowIds(`notices-kind-${key}`);
				return (
					<li className="flex min-w-0 items-center gap-2.5" key={key}>
						<span
							aria-hidden="true"
							className={cn(TILE, "size-7 rounded-lg [&_svg]:size-3.5")}
							style={tileStyle(hue)}
						>
							<Icon />
						</span>
						<Label
							className="min-w-0 flex-1"
							htmlFor={ids.control}
							id={ids.label}
						>
							{label}
						</Label>
						<Switch
							aria-labelledby={ids.label}
							checked={settings.categories[key]}
							disabled={disabled}
							id={ids.control}
							onCheckedChange={(next) =>
								onChange({ categories: { [key]: next } })
							}
						/>
					</li>
				);
			})}
		</ul>
	);
}
