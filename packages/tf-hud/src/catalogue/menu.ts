// The main menu: mainmenuoverride.res and the matchmaking bar along its top.

import { element, ui } from "./define";
import type { ElementDef, ElementKind, Paint, ScreenDef } from "./types";

const MENU = ui("mainmenuoverride");
const DASHBOARD = ui("matchmakingdashboard");

function menu(
	id: string,
	kind: ElementKind,
	name: string,
	panel: string,
	paint: Paint = "none",
	personal = false
): ElementDef {
	return element(id, kind, name, MENU, panel, {
		paint,
		...(personal ? { personal } : {}),
	});
}

function topBar(id: string, name: string, panel: string): ElementDef {
	return element(id, "button", name, DASHBOARD, ["TopBar", panel], {
		paint: "text",
	});
}

export const MENU_SCREEN: ScreenDef = {
	elements: [
		menu("logo", "logo", "Logo", "TFLogoImage", "image"),
		menu("character", "image", "Character art", "TFCharacterImage", "image"),
		menu("background", "image", "Background", "Background", "image"),
		topBar("play", "Play button", "FindAGameButton"),
		topBar("resume", "Resume button", "ResumeButton"),
		topBar("disconnect", "Disconnect button", "DisconnectButton"),
		topBar("quit", "Quit button", "QuitButton"),
		topBar("chatToggle", "Party chat button", "ToggleChatButton"),
		element("topBar", "panel", "Top bar", DASHBOARD, "TopBar"),
		menu("items", "button", "Items button", "CharacterSetupButton", "text"),
		menu("store", "button", "Store button", "GeneralStoreButton", "text"),
		menu(
			"newItems",
			"image",
			"New items marker",
			"StoreHasNewItemsImage",
			"image"
		),
		menu("settings", "button", "Options button", "SettingsButton", "text"),
		menu(
			"advanced",
			"button",
			"Advanced options button",
			"TF2SettingsButton",
			"text"
		),
		menu(
			"forums",
			"button",
			"New user forums button",
			"NewUserForumsButton",
			"text"
		),
		menu(
			"achievements",
			"button",
			"Achievements button",
			"AchievementsButton",
			"text"
		),
		menu(
			"commentary",
			"button",
			"Commentary button",
			"CommentaryButton",
			"text"
		),
		menu(
			"coach",
			"button",
			"Coach players button",
			"CoachPlayersButton",
			"text"
		),
		menu("workshop", "button", "Workshop button", "WorkshopButton", "text"),
		menu("replay", "button", "Replays button", "ReplayButton", "text"),
		menu("reportBug", "button", "Report bug button", "ReportBugButton", "text"),
		menu(
			"backToReplays",
			"button",
			"Back to replays button",
			"BackToReplaysButton",
			"text"
		),
		menu(
			"promoCodes",
			"button",
			"Promo codes button",
			"ShowPromoCodesButton",
			"text"
		),
		menu(
			"reportPlayer",
			"button",
			"Report player button",
			"ReportPlayerButton"
		),
		menu("callVote", "button", "Call vote button", "CallVoteButton"),
		menu("mute", "button", "Mute players button", "MutePlayersButton"),
		menu(
			"requestCoach",
			"button",
			"Request coach button",
			"RequestCoachButton"
		),
		menu("vr", "button", "VR mode button", "VRModeButton"),
		menu(
			"notificationsButton",
			"button",
			"Notifications button",
			"Notifications_ShowButtonPanel"
		),
		menu("streamsButton", "button", "Streams button", "WatchStreamButton"),
		menu("questsButton", "button", "Contracts button", "QuestLogButton"),
		menu("newsButton", "button", "News button", "MOTD_ShowButtonPanel"),
		menu("news", "panel", "News panel", "MOTD_Panel"),
		menu(
			"notifications",
			"panel",
			"Notifications panel",
			"Notifications_Panel"
		),
		menu("rank", "panel", "Rank panel", "RankPanel"),
		menu("rankModel", "panel", "Rank medal", "RankModelPanel"),
		menu("friends", "panel", "Friends list", "FriendsContainer", "none", true),
		menu("event", "panel", "Event promo", "EventPromo"),
		menu("footer", "image", "Footer bar", "BackgroundFooter", "image"),
		menu("footerLine", "image", "Footer line", "FooterLine", "image"),
	],
	id: "menu",
	name: "Main menu",
	set: "mannworks",
};
