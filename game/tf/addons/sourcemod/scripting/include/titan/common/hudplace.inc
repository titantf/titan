// Heights of the centred HUD texts (titantf/titan#1649, docs/game/HUD.md). Near the top: under everything TF2 draws at the
// top of the screen. In Mann vs. Machine the wave panel, its robot icons and the boss or Tank bar end at about
// 17% of the height; one line of HUD text is about 3.7%.
#if defined _titan_common_hudplace_included
 #endinput
#endif
#define _titan_common_hudplace_included

/** What stays up while you play: the Legend you fight, three lines (#1839). After a mission: its rating. */
#define TITAN_HUD_TOP_Y 0.18
/** News for a few seconds under that, two lines: level-ups, the Team Contract, a wait for the server. */
#define TITAN_HUD_NEWS_Y 0.30
/** One line right under the news: a new tank's health, which comes while a level-up or a breakthrough shows. */
#define TITAN_HUD_TANK_Y 0.38
/**
 * Two lines right under the news: whose REM or round start music plays. A REM starts at the end of a round, when XP
 * brings level-ups. It ends at about 45%, where TF2's win panel starts. No tank comes then.
 */
#define TITAN_HUD_MUSIC_Y 0.38
/**
 * The name of the custom weapon a player switches to (titan/weapon-name, #1661): one place per kind of map, whatever
 * its length. In Mann vs. Machine right above the health and the ammo. Other maps have
 * their flags, control points or cart there, from 67% down (stock HUD): the name goes over those, under the crosshair.
 */
#define TITAN_HUD_WEAPON_Y      0.76
#define TITAN_HUD_WEAPON_GOAL_Y 0.62

/** The height for a weapon's name. */
stock float TitanHud_WeaponY(bool mvm)
{
	return mvm ? TITAN_HUD_WEAPON_Y : TITAN_HUD_WEAPON_GOAL_Y;
}
