// The in-game HUD: everything drawn over the world while you play. This file
// holds the player's own panels (health, ammo, ÜberCharge, crosshair, damage,
// kill feed, chat); game-status.ts holds timers, objectives and notices.

import {
	element,
	frame,
	HUDLAYOUT,
	part,
	setting,
	shadowed,
	ui,
} from "./define";
import { STATUS_ELEMENTS } from "./game-status";
import type { ScreenDef } from "./types";

const DAMAGE_FILE = ui("huddamageaccount");
const DAMAGE_PANEL = [{ file: DAMAGE_FILE, panel: ["CDamageAccountPanel"] }];

/**
 * A centred label of one or a few characters; the compiler gives it a font.
 * The crosshair and the hitmarker share it, the hitmarker starts see-through
 * and the DamagedPlayer animation flashes it.
 */
function glyphPanel(
	fieldName: string,
	labelText: string,
	fgcolor: string,
	extra: Record<string, string> = {}
): Record<string, string> {
	return {
		ControlName: "CExLabel",
		enabled: "1",
		fgcolor,
		fieldName,
		labelText,
		tall: "50",
		textAlignment: "center",
		visible: "1",
		wide: "50",
		xpos: "c-25",
		ypos: "c-25",
		zpos: "1",
		...extra,
	};
}

const LAST_DAMAGE_PANEL = {
	ControlName: "CExLabel",
	enabled: "1",
	fgcolor: "TanLight",
	fieldName: "DamageAccountValue",
	font: "HudFontMediumBold",
	labelText: "%metal%",
	tall: "20",
	textAlignment: "center",
	visible: "1",
	wide: "60",
	xpos: "c-150",
	ypos: "c40",
};

export const GAME_SCREEN: ScreenDef = {
	elements: [
		element(
			"health",
			"health",
			"Health",
			ui("hudplayerhealth"),
			"HudPlayerHealth",
			{
				parts: [
					part("value", "Health number", "PlayerStatusHealthValue", "text", {
						number: true,
					}),
					part("max", "Max health", "PlayerStatusMaxHealthValue", "text"),
					part("cross", "Health cross", "PlayerStatusHealthImage", "image", {
						decor: true,
					}),
					part(
						"crossBg",
						"Cross outline",
						"PlayerStatusHealthImageBG",
						"image",
						{ decor: true }
					),
					part(
						"bonus",
						"Overheal glow",
						"PlayerStatusHealthBonusImage",
						"image",
						{ decor: true }
					),
				],
			}
		),
		element("ammo", "ammo", "Ammo", HUDLAYOUT, "HudWeaponAmmo", {
			parts: [
				shadowed("clip", "Clip", "AmmoInClip", { number: true }),
				shadowed("reserve", "Reserve", "AmmoInReserve", { number: true }),
				shadowed("noClip", "Ammo without clip", "AmmoNoClip", { number: true }),
				part("bg", "Background", "HudWeaponAmmoBG", "image", { decor: true }),
				part("low", "Low ammo flash", "HudWeaponLowAmmoImage", "image", {
					decor: true,
				}),
			],
			partsFile: ui("hudammoweapons"),
		}),
		element(
			"playerClass",
			"image",
			"Class portrait",
			ui("hudplayerclass"),
			"HudPlayerClass",
			{
				decor: true,
				parts: [
					part("image", "Class image", "PlayerStatusClassImage", "image"),
					part(
						"imageBg",
						"Class image background",
						"PlayerStatusClassImageBG",
						"image"
					),
					part("spy", "Disguise image", "PlayerStatusSpyImage", "image"),
					part("model", "3D class model", "classmodelpanel", "none"),
					part("modelBg", "3D model background", "classmodelpanelBG", "image"),
				],
			}
		),
		frame("killfeed", "killfeed", "Kill feed", "HudDeathNotice", {
			settings: [
				setting("lines", "Lines shown", "MaxDeathNotices", "int", {
					max: 12,
					min: 1,
				}),
				setting("lineHeight", "Line height", "LineHeight", "int", {
					max: 40,
					min: 8,
				}),
				setting("lineSpacing", "Line spacing", "LineSpacing", "int", {
					max: 20,
					min: 0,
				}),
				setting("iconScale", "Icon scale", "IconScale", "number", {
					max: 1,
					min: 0.1,
				}),
				setting("cornerRadius", "Corner radius", "CornerRadius", "int", {
					max: 10,
					min: 0,
				}),
				setting("rightAligned", "Grow from the right", "RightJustify", "bool"),
				setting("font", "Font", "TextFont", "font"),
				setting("blue", "BLU names", "TeamBlue", "colour"),
				setting("red", "RED names", "TeamRed", "colour"),
				setting("icon", "Weapon icons", "IconColor", "colour"),
				setting("localText", "Your kills: text", "LocalPlayerColor", "colour"),
				setting("background", "Background", "BaseBackgroundColor", "colour"),
				setting(
					"localBackground",
					"Your kills: background",
					"LocalBackgroundColor",
					"colour"
				),
			],
		}),
		frame("crosshair", "crosshair", "Crosshair", "TitanCrosshair", {
			create: glyphPanel("TitanCrosshair", "+", "242 242 242 255"),
			paint: "text",
			settings: [
				setting("glyph", "Crosshair characters", "labelText", "text", {
					max: 4,
					min: 1,
				}),
			],
		}),
		frame("hitmarker", "crosshair", "Hitmarker", "TitanHitmarker", {
			create: glyphPanel("TitanHitmarker", "x", "255 70 60 255", {
				alpha: "0",
				zpos: "2",
			}),
			paint: "text",
			settings: [
				setting("glyph", "Hitmarker characters", "labelText", "text", {
					max: 4,
					min: 1,
				}),
			],
		}),
		frame("damage", "damage", "Damage numbers", "CDamageAccountPanel", {
			parts: [
				part("lastDamage", "Last damage dealt", "DamageAccountValue", "text", {
					create: LAST_DAMAGE_PANEL,
				}),
			],
			partsFile: DAMAGE_FILE,
			settings: [
				setting("damage", "Damage colour", "NegativeColor", "colour", {
					targets: DAMAGE_PANEL,
				}),
				setting("heal", "Healing colour", "PositiveColor", "colour", {
					targets: DAMAGE_PANEL,
				}),
				setting("font", "Font", "delta_item_font", "font", {
					targets: DAMAGE_PANEL,
				}),
				setting("bigFont", "Font for big hits", "delta_item_font_big", "font", {
					targets: DAMAGE_PANEL,
				}),
				setting("lifetime", "Seconds shown", "delta_lifetime", "number", {
					max: 10,
					min: 0.1,
					targets: DAMAGE_PANEL,
				}),
			],
		}),
		frame("uber", "uber", "ÜberCharge", "HudMedicCharge", {
			parts: [
				part("label", "ÜberCharge label", "ChargeLabel", "text"),
				part("meter", "Charge bar", "ChargeMeter", "text"),
				part("count", "Vaccinator charges", "IndividualChargesLabel", "text", {
					number: true,
				}),
				part("meter1", "Vaccinator bar 1", "ChargeMeter1", "text"),
				part("meter2", "Vaccinator bar 2", "ChargeMeter2", "text"),
				part("meter3", "Vaccinator bar 3", "ChargeMeter3", "text"),
				part("meter4", "Vaccinator bar 4", "ChargeMeter4", "text"),
				part("resist", "Resist icon", "ResistIcon", "image"),
				part("bg", "Background", "Background", "image", { decor: true }),
			],
			partsFile: ui("hudmediccharge"),
		}),
		frame("chat", "chat", "Chat", "HudChat", {
			also: [{ file: ui("basechat"), panel: ["HudChat"] }],
			parts: [
				part("history", "Chat lines", "HudChatHistory", "text"),
				part("input", "Input line", "ChatInputLine", "none"),
				part("filters", "Filters button", "ChatFiltersButton", "text"),
			],
			partsFile: ui("basechat"),
		}),
		...STATUS_ELEMENTS,
	],
	id: "game",
	name: "In game",
	set: "2fort",
};
