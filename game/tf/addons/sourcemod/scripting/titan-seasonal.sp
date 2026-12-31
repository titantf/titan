// titan-seasonal — holiday events, Halloween bosses and game-mode glue
// (docs/game/ARCHITECTURE.md §10.1 "titan-seasonal", §16.2 I6–I8).
// Replaces the legacy titan/event/** (automated holiday hooks, Halloween
// spells / rare spells / zombie hordes, winter snow and fog, April Fools
// admin pranks), titan/boss/* (MONOCULUS / Merasmus spawns), the Rick May
// soldier statues (titan/misc/soldierstatue.sp, sole owner) with the tribute
// of titan/event.sp, titan/gamemode/{sf2,ff2,ma}.sp, the SF2 page / escape XP
// of titan/event.sp, the holiday cvars of core.sp and `sm_fh` (force holiday).
//
// The holiday calendar is the bootstrap server section `seasonal.active.*`
// (computed server-side from the UTC date); `sm_fh` / `titan_force_holiday`
// overrides it on this server, as before. XP: SF2 pages / escapes and Rick May
// tributes add base XP through titan-economy (TitanEconomy_AwardXP, counters
// `xp:pageCollected|escaped|tribute`); a defeated boss is the server-scoped
// `seasonal.boss.defeated` (the server grants the boss XP to every present
// participant). Law progress goes through titan-law when loaded. Both are
// optional dependencies (§10.2).
//
// Modules (titan-seasonal/*.sp): globals, calendar, halloween, zombiemob, spells,
// horde (and how its zombies die: zombieremains, zombiedeath, zombieblood, #1512), boss, sky,
// weather (snow, fog, storm and ash, #1131, #1299; rain and falling leaves in weather_fall, #1857), the themes of a map (themes_pure,
// themes, themes_color, themes_exposure, themes_dates, themes_choose, themes_menu, themes_item, themes_report: another sky, light, fog and colours;
// themes_look, themes_skies, themes_custom, themes_presets: an admin's own mix and the ones saved for every server, #1857;
// chosen with !themes, in the admin panel, with a Weather Machine or by the date: Twilight on every
// server at New Year, and with snow in Christmas week, #330, #1768, #1917), fools, rickmay, gamemodes,
// the New Year countdown and show (newyear_pure, newyear, newyear_show: #1243,
// #1540), word of the next one and of a midnight that has passed (newyear_notice:
// #1684), the fireworks of that show and of an MvM victory (newyear_show_pure,
// newyear_fx, newyear_fx_sound, newyear_flares, newyear_volley: #1540; in the 3D skybox and
// around the players: newyear_skybox_pure, newyear_skybox, newyear_near: #1768), Merry Christmas in the sky on 25 December (christmas_pure,
// christmas: #1611) and the MvM victory fireworks (fireworks_pure, fireworks,
// fireworks_victory, victory: #1328, #1524), and the show of a Fireworks Show item on the
// same engine (fireworks_item: #1979; TitanSeasonal_CanStartFireworks / _StartFireworks). Natives
// (include <titan/seasonal>): TitanSeasonal_CanStartWeather /
// TitanSeasonal_StartWeather, the Weather Machine consumable of
// titan-consumables (weather.sp, #1064, #1299), with TitanSeasonal_ItemTheme / _CanStartTheme /
// _StartTheme / _NewYearTheme / _ChristmasWeek for its themes (themes_item.sp, #330), TitanSeasonal_SpawnMusic, the
// season's TF2 track in spawn rooms (spawntrack_pure, spawntrack: #162), which
// titan-effects plays, TitanSeasonal_GetNewYearShow with its forward
// TitanSeasonal_OnNewYearShow (newyear_show.sp), and TitanSeasonal_NewYearPassed
// for the New Year contract (newyear_notice.sp). The timed effects of the
// website's events (effects_pure, effects: #381, #392; allcrits: #391; the boss
// fight in boss.sp: #338) come from the server section `eventEffects`; natives
// TitanSeasonal_EffectPercent and TitanSeasonal_EffectAt tell titan-supply and
// titan-players. fools_ducks: ducks out of hurt players in April Fools (#100).
// The server XP meter (xpmeter_pure, xpmeter: #127): XP earned in play fills it,
// and a full one brings the Wheel of Fate of titan-consumables. TitanSeasonal_CanSpawnZombies /
// TitanSeasonal_SpawnZombie: zombies for its zombie items (horde.sp, #887, #1252).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/lowperf>
#include <titan/common/aot-side>
#include <titan/common/campaign>
#include <titan/common/chat>
#include <titan/version>
#include <titan/hidden>
#include <titan/nopay>
#include <titan/playerboss>
#include <titan/common/entity>
#include <titan/common/hudplace>
#include <titan/common/motd>
#include <titan/common/particle>
#include <titan/common/shimmer-letters>
#include <titan/common/tag>
#include <titan/common/worldtext>
#include <titan/events/presentation-gamemodes>
#include <titan/menu>
#include <titan/seasonal>
#include <titan/spots>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/law>
#include <titan/economy>
#include <titan/hud>
#include <titan/legends>
#define REQUIRE_PLUGIN

#include "titan-seasonal/pure.sp"
#include "titan-seasonal/newyear_pure.sp"
#include "titan-seasonal/themes_pure.sp"
#include "titan-seasonal/newyear_show_pure.sp"
#include "titan-seasonal/newyear_sound_pure.sp"
#include "titan-seasonal/newyear_skybox_pure.sp"
#include "titan-seasonal/christmas_pure.sp"
#include "titan-seasonal/fireworks_pure.sp"
#include "titan-seasonal/spawntrack_pure.sp"
#include "titan-seasonal/effects_pure.sp"
#include "titan-seasonal/boss_pure.sp"
#include "titan-seasonal/xpmeter_pure.sp"
#include "titan-seasonal/globals.sp"
#include "titan-seasonal/calendar.sp"
#include "titan-seasonal/halloween.sp"
#include "titan-seasonal/zombiemob.sp"
#include "titan-seasonal/spells.sp"
#include "titan-seasonal/horde.sp"
#include "titan-seasonal/zombieremains.sp"
#include "titan-seasonal/zombiedeath.sp"
#include "titan-seasonal/zombieblood.sp"
#include "titan-seasonal/boss.sp"
#include "titan-seasonal/sky.sp"
#include "titan-seasonal/weather_fog.sp"
#include "titan-seasonal/snowfall_pure.sp"
#include "titan-seasonal/snowfar_pure.sp"
#include "titan-seasonal/weather_fall_pure.sp"
#include "titan-seasonal/weather_snow.sp"
#include "titan-seasonal/weather_fall_stack.sp"
#include "titan-seasonal/weather_fall.sp"
#include "titan-seasonal/weather.sp"
#include "titan-seasonal/themes_color.sp"
#include "titan-seasonal/themes_exposure.sp"
#include "titan-seasonal/weather_snow_far.sp"
#include "titan-seasonal/themes.sp"
#include "titan-seasonal/themes_dates.sp"
#include "titan-seasonal/themes_choose.sp"
#include "titan-seasonal/themes_menu.sp"
#include "titan-seasonal/themes_custom.sp"
#include "titan-seasonal/themes_custom_air.sp"
#include "titan-seasonal/themes_presets.sp"
#include "titan-seasonal/themes_item.sp"
#include "titan-seasonal/themes_report.sp"
#include "titan-seasonal/fools.sp"
#include "titan-seasonal/fools_ducks.sp"
#include "titan-seasonal/rickmay.sp"
#include "titan-seasonal/gamemodes.sp"
#include "titan-seasonal/newyear_fx.sp"
#include "titan-seasonal/newyear_fx_sound.sp"
#include "titan-seasonal/newyear_flares.sp"
#include "titan-seasonal/newyear_skybox.sp"
#include "titan-seasonal/newyear_near.sp"
#include "titan-seasonal/newyear_volley.sp"
#include "titan-seasonal/fireworks.sp"
#include "titan-seasonal/fireworks_victory.sp"
#include "titan-seasonal/fireworks_item.sp"
#include "titan-seasonal/newyear_show.sp"
#include "titan-seasonal/newyear_hud.sp"
#include "titan-seasonal/newyear.sp"
#include "titan-seasonal/newyear_notice.sp"
#include "titan-seasonal/christmas.sp"
#include "titan-seasonal/victory.sp"
#include "titan-seasonal/spawntrack.sp"
#include "titan-seasonal/allcrits.sp"
#include "titan-seasonal/effects.sp"
#include "titan-seasonal/xpmeter.sp"

public Plugin myinfo =
{
	name = "Titan Seasonal",
	author = "Titan",
	description = "Holiday events, the New Year countdown, Merry Christmas in the sky, Halloween bosses, soldier statues and SF2 / FF2 / Machine Attacks glue",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Gamemodes_MarkOptional();
	XpMeter_MarkOptional();
	Titan_MarkAotOptional(); // the side the players are on: victory.sp, halloween.sp
	CreateNative("TitanSeasonal_CanStartWeather", Native_CanStartWeather); // the Weather Machine of titan-consumables (weather.sp)
	CreateNative("TitanSeasonal_StartWeather", Native_StartWeather);
	CreateNative("TitanSeasonal_ItemTheme", Native_ItemTheme); // its themes (themes_item.sp)
	CreateNative("TitanSeasonal_CanStartTheme", Native_CanStartTheme);
	CreateNative("TitanSeasonal_StartTheme", Native_StartTheme);
	CreateNative("TitanSeasonal_NewYearTheme", Native_NewYearTheme);
	CreateNative("TitanSeasonal_ChristmasWeek", Native_ChristmasWeek);
	CreateNative("TitanSeasonal_CanStartFireworks", Native_CanStartFireworks); // the Fireworks Show of titan-consumables (fireworks_item.sp)
	CreateNative("TitanSeasonal_StartFireworks", Native_StartFireworks);
	CreateNative("TitanSeasonal_SpawnMusic", Native_SpawnMusic); // spawnmusic.sp of titan-effects
	CreateNative("TitanSeasonal_GetNewYearShow", Native_GetNewYearShow); // newyear_show.sp
	CreateNative("TitanSeasonal_NewYearPassed", Native_NewYearPassed); // the contract of titan-law (newyear_notice.sp)
	CreateNative("TitanSeasonal_EffectPercent", Native_EffectPercent); // titan-supply (effects.sp)
	CreateNative("TitanSeasonal_EffectAt", Native_EffectAt); // !events of titan-players
	CreateNative("TitanSeasonal_CanSpawnZombies", Native_CanSpawnZombies); // the zombie items of titan-consumables (horde.sp)
	CreateNative("TitanSeasonal_SpawnZombie", Native_SpawnZombie);
	RegPluginLibrary(TITAN_SEASONAL_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	g_hEventHud = CreateHudSynchronizer();
	Globals_LoadGameData();
	Calendar_Init();
	Halloween_Init();
	ZombieMob_Init();
	Spells_Init();
	Horde_Init();
	ZombieRemains_Init();
	ZombieDeath_Init();
	ZombieBlood_Init();
	Boss_Init();
	Weather_Init();
	Theme_Init();
	Fools_Init();
	Ducks_Init();
	RickMay_Init();
	Gamemodes_Init();
	NewYear_Init();
	NYNotice_Init();
	Christmas_Init();
	Victory_Init();
	Effects_Init();
	XpMeter_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	g_bEconomy = LibraryExists("titan-economy");
	g_bAttrib = LibraryExists("tf2attributes");
	for (int client = 1; client <= MaxClients; client++)
	{
		Seasonal_ResetClient(client);
		if (g_bApi && Seasonal_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Seasonal_LoadSettings(client);
		}
	}
	Calendar_Refresh();
	Effects_Refresh();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Calendar_Refresh();
		Effects_Refresh();
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
	else if (StrEqual(name, "titan-economy"))
	{
		g_bEconomy = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = false;
	}
	else if (StrEqual(name, "titan-economy"))
	{
		g_bEconomy = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnMapStart()
{
	Calendar_Refresh();
	TitanSpots_OnMapStart();
	Halloween_OnMapStart();
	Spells_OnMapStart();
	Horde_OnMapStart();
	ZombieRemains_OnMapStart();
	ZombieDeath_OnMapStart();
	ZombieBlood_OnMapStart();
	Boss_OnMapStart();
	RickMay_OnMapStart();
	Weather_OnMapStart();
	Theme_OnMapStart(); // after the weather: it resets the fog
	NewYear_OnMapStart();
	Christmas_OnMapStart(); // after the New Year: it resets the sky spot
	Victory_OnMapStart();
	SpawnTrack_OnMapStart();
	Ducks_OnMapStart();
	Effects_OnMapStart();
	XpMeter_OnMapStart();
}

public void OnMapEnd()
{
	Weather_OnMapEnd();
	Fireworks_OnMapEnd();
	NewYear_OnMapEnd();
	Christmas_End();
	Effects_OnMapEnd(); // all crits off
}

public void OnConfigsExecuted()
{
	Calendar_ApplyCvars();
	Weather_Refresh(); // the map's weather (also on a late load)
	SpawnTrack_Log();
}

public void OnPluginEnd()
{
	AllCrits_Set(false);
	Ducks_OnPluginEnd();
	ZombieMob_Restore();
	ZombieRemains_OnPluginEnd(); // bodies, parts and the ragdoll count
	TitanSpots_Cleanup(); // the spot finder's script entity
	Fireworks_Stop("stopped: plugin unloaded");
	NewYear_OnPluginEnd(); // the sky clock and the show
	Christmas_End(); // the letters in the sky
	Theme_OnPluginEnd(); // the light, the sun, the colours and the far fog
	Weather_OnPluginEnd(); // what falls and our fog
}

public void OnClientPutInServer(int client)
{
	AllCrits_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Weather_OnClientDisconnect(client);
	Theme_OnClientDisconnect(client);
	Christmas_OnClientDisconnect(client);
	Boss_OnClientDisconnect(client);
	Seasonal_ResetClient(client);
}

public void TitanAPI_OnBootstrap()
{
	Calendar_Refresh();
	Effects_Refresh();
	Calendar_ApplyCvars();
	Weather_Refresh();
	SpawnTrack_Log();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Seasonal_LoadSettings(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Seasonal_LoadSettings(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_SEASONAL_BOSS_DEFEATED))
	{
		Boss_OnResult(status, result);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	Halloween_OnEntityCreated(entity, classname);
	Horde_OnEntityCreated(entity, classname);
	ZombieMob_OnEntityCreated(entity, classname);
}

/** The all-crits event (allcrits.sp, #391): every shot is a crit from the barrel on. */
public Action TF2_CalcIsAttackCritical(int client, int weapon, char[] weaponname, bool &result)
{
	if (!AllCrits_On())
	{
		return Plugin_Continue;
	}
	result = true;
	return Plugin_Changed;
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (condition == TFCond_Taunting)
	{
		RickMay_OnTaunt(client);
	}
}
