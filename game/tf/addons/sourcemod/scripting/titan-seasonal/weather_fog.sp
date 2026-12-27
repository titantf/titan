// titan-seasonal: the weather looks and their fog (weather.sp,
// titantf/titan#1131, #1299; legacy CreateFog of titan/event/winter). Included
// before weather.sp. The fog of the map's theme (themes.sp, titantf/titan#330) is one
// more look, with its values from the table in themes_pure.sp and a controller for
// each theme, so one theme blends into the next. An admin can look at a theme
// alone first (Fog_Preview): a controller only that player gets.
//
// One fog controller of our own per look, set on players with `snow` on: the
// map's fog is never changed, so players with `snow` off keep the map's look,
// and turning it off, another weather or the end of the weather puts that look
// back. The fog is thin on purpose (at most 30% at any distance), so nobody can
// hide in it. Slender maps have none of ours: there the bosses see as far as a player's fog (Fog_MapKeeps).
//
// The storm's lightning is the storm fog itself: every 25 to 55 seconds (in a mix or a preset
// more or less often) its colour glides a little brighter over 1.2 s and back over 1.2 s (the client
// blends, the server only sends the two colours). At 30% density the picture
// brightens by under a tenth, far below what counts as a flash (photosensitive
// players), and there is no white screen, light change, strobe or sound. A theme
// with THEME_LIGHTNING (storm, stormy night) has the same.

#define FOG_NONE_NAME   "titan_map_fog"  // the map's own fog when it had no name, or our controller without fog
#define FOG_GONE_NAME   "titan_old_fog"  // ours, on its way out
#define FOG_THEME_NAME  "titan_theme_fog" // with "_" and the name of the theme behind it
#define FOG_PREVIEW_NAME "titan_theme_fog_preview" // the theme one admin looks at alone
#define FOG_THEME_BLEND 3.0 // seconds a theme's fog takes to come up

#define LIGHTNING_BLEND     1.2 // seconds up, and seconds down again
#define LIGHTNING_HOLD      1.6 // from the start of the rise to the start of the fall

enum WeatherType
{
	Weather_None = 0,
	Weather_Rain,
	Weather_Snow,
	Weather_Ash,
	Weather_Fog,
	Weather_Storm,
	Weather_Theme, // not a weather of its own: the fog of the map's theme
	Weather_TypeCount
}

stock const char g_sWeatherNames[][] = { "none", "rain", "snow", "ash", "fog", "storm", "theme" };

// The fog of each look ("" = none). Snow's is the Christmas fog, only up at Christmas (Weather_FogWanted).
static const char s_sFogName[][] = { "", "", "titan_snow_fog", "titan_ash_fog", "titan_weather_fog", "titan_storm_fog", FOG_THEME_NAME };
static const char s_sFogColor[][] = { "", "", "221 249 241", "104 94 86", "190 198 204", "92 100 112", "" };
static const float s_flFogStart[] = { 0.0, 0.0, -100.0, 100.0, 0.0, 100.0, 0.0 };
static const float s_flFogEnd[] = { 0.0, 0.0, 500.0, 1800.0, 1500.0, 1800.0, 0.0 };
static const float s_flFogDensity[] = { 0.0, 0.0, 0.10, 0.28, 0.30, 0.30, 0.0 };
static const int s_iStormColor[4] = { 92, 100, 112, 255 };
static const int s_iLightningColor[4] = { 170, 182, 200, 255 };
static const int s_iThemeLightning[3] = { 78, 84, 94 }; // on top of the colour of a theme's own fog
static const float s_flLightningGap[][2] = { { 25.0, 55.0 }, { 50.0, 90.0 }, { 25.0, 55.0 }, { 12.0, 25.0 } }; // seconds, for off (unused), light, normal and heavy

static WeatherType s_eFogLook = Weather_None;  // the look whose fog players with `snow` on have
static char s_sFogUp[32];                      // ... and the name of its controller
static int s_iFogPreview;                      // the player who looks at a theme alone (0 = nobody)
static ThemeId s_eFogPreview = Theme_None;     // ... and that theme
static bool s_bFogGiven[MAXPLAYERS + 1];       // this player got a fog of ours on this map
static Handle s_hLightning;                    // the storm's next step (one-shot timers, one at a time)

void Fog_OnMapStart()
{
	// The map change removed the controllers and stopped the timer.
	s_eFogLook = Weather_None;
	s_sFogUp[0] = '\0';
	s_iFogPreview = 0;
	s_hLightning = null;
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_bFogGiven[client] = false;
	}
}

void Fog_OnClientDisconnect(int client)
{
	s_bFogGiven[client] = false;
	if (client == s_iFogPreview)
	{
		Fog_PreviewEnd();
	}
}

/** The look whose fog is up on this map (Weather_None = no fog of ours). */
WeatherType Fog_Look()
{
	return s_eFogLook;
}

/** This map keeps its own fog: no fog of a theme or a weather. */
bool Fog_MapKeeps()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return Theme_KeepsMapFog(map);
}

/** The env_fog_controller named `name`, or -1. */
static int Fog_Find(const char[] name)
{
	char target[64];
	int fog = -1;
	while ((fog = FindEntityByClassname(fog, "env_fog_controller")) != -1)
	{
		GetEntPropString(fog, Prop_Data, "m_iName", target, sizeof(target));
		if (StrEqual(target, name))
		{
			return fog;
		}
	}
	return -1;
}

/** A name of our own weather fogs (never the map's fog). */
static bool Fog_IsOurs(const char[] name)
{
	if (StrEqual(name, FOG_GONE_NAME) || StrContains(name, FOG_THEME_NAME) == 0)
	{
		return true;
	}
	for (int i = 0; i < sizeof(s_sFogName); i++)
	{
		if (s_sFogName[i][0] != '\0' && StrEqual(name, s_sFogName[i]))
		{
			return true;
		}
	}
	return false;
}

/** The name of the controller of a look: a theme has one of its own. */
static void Fog_Name(WeatherType look, char[] name, int maxlen)
{
	if (look == Weather_Theme)
	{
		ThemeLook own;
		Look_Of(Theme_Current(), own);
		if (Theme_IsOwn(Theme_Current()))
		{
			Format(name, maxlen, "%s_%d", FOG_THEME_NAME, own.version); // a changed mix blends into the new one
			return;
		}
		int snow[3];
		Format(name, maxlen, "%s_%s", FOG_THEME_NAME, ThemeDate_SnowFog(snow) ? "christmas" : own.name);
		return;
	}
	strcopy(name, maxlen, s_sFogName[look]);
}

/** The colour ("r g b") and the numbers of the fog of a look, or of `theme` for the look of a theme. */
static void Fog_Values(WeatherType look, ThemeId theme, char[] color, int maxlen, float &start, float &end, float &density)
{
	if (look == Weather_Theme)
	{
		ThemeLook own;
		Look_Of(theme, own);
		int snow[3];
		if (theme == Theme_Current() && ThemeDate_SnowFog(snow))
		{
			own.fogColor = snow; // Christmas week where no flakes fall
		}
		Format(color, maxlen, "%d %d %d", own.fogColor[0], own.fogColor[1], own.fogColor[2]);
		start = own.fogStart;
		end = own.fogEnd;
		density = own.fogDensity;
		return;
	}
	strcopy(color, maxlen, s_sFogColor[look]);
	start = s_flFogStart[look];
	end = s_flFogEnd[look];
	density = s_flFogDensity[look];
}

/** The controller of a look, made when missing (Weather_None: one without fog), or -1 when it cannot be made. */
static int Fog_Controller(WeatherType look)
{
	char name[32];
	Fog_Name(look, name, sizeof(name));
	return Fog_Make(look, Theme_Current(), look == Weather_None ? FOG_NONE_NAME : name);
}

/** The controller `name` with the fog of a look, or of `theme`; made when missing. */
static int Fog_Make(WeatherType look, ThemeId theme, const char[] name)
{
	int fog = Fog_Find(name);
	if (fog != -1 || !Titan_CanSpawnEntity())
	{
		return fog;
	}
	fog = CreateEntityByName("env_fog_controller");
	if (fog <= MaxClients)
	{
		return -1;
	}
	DispatchKeyValue(fog, "targetname", name);
	DispatchKeyValue(fog, "fogenable", look == Weather_None ? "0" : "1");
	if (look != Weather_None)
	{
		char color[16];
		float start, end, density;
		Fog_Values(look, theme, color, sizeof(color), start, end, density);
		DispatchKeyValue(fog, "fogblend", "0");
		DispatchKeyValue(fog, "fogcolor", color);
		DispatchKeyValue(fog, "fogcolor2", color);
		DispatchKeyValueFloat(fog, "fogstart", start);
		DispatchKeyValueFloat(fog, "fogend", end);
		DispatchKeyValueFloat(fog, "fogmaxdensity", density);
		DispatchKeyValueFloat(fog, "foglerptime", look == Weather_Theme ? FOG_THEME_BLEND : LIGHTNING_BLEND);
	}
	DispatchSpawn(fog);
	if (look != Weather_None)
	{
		AcceptEntityInput(fog, "TurnOn");
	}
	return fog;
}

/**
 * Puts up the fog of `look` for every player with `snow` on and takes the last
 * one down (cheap when nothing changed; a look without fog gives everyone the
 * map's own back). False when it could not be made: the last one stays.
 */
bool Fog_Set(WeatherType look)
{
	if (s_sFogName[look][0] == '\0')
	{
		look = Weather_None;
	}
	char name[32], old[32];
	Fog_Name(look, name, sizeof(name));
	if (look == s_eFogLook && StrEqual(name, s_sFogUp) && (look == Weather_None || Fog_Find(name) != -1))
	{
		return true;
	}
	if (look != Weather_None && Fog_Controller(look) == -1)
	{
		LogMessage("Weather: no room for entities, no %s fog on this map", g_sWeatherNames[look]);
		return false;
	}
	WeatherType before = s_eFogLook;
	s_eFogLook = look;
	strcopy(old, sizeof(old), s_sFogUp);
	strcopy(s_sFogUp, sizeof(s_sFogUp), name);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Seasonal_IsHuman(client))
		{
			Fog_Apply(client);
		}
	}
	if (old[0] != '\0' && !StrEqual(old, name))
	{
		Fog_Remove(old);
	}
	if (look == Weather_None)
	{
		LogMessage("Weather: %s fog off, the map's own fog is back", g_sWeatherNames[before]);
		return true;
	}
	char color[16];
	float start, end, density;
	Fog_Values(look, Theme_Current(), color, sizeof(color), start, end, density);
	char flash[64];
	if (Fog_Stormy())
	{
		int amount = Lightning_Amount();
		Format(flash, sizeof(flash), ", soft lightning every %.0f to %.0f s", s_flLightningGap[amount][0], s_flLightningGap[amount][1]);
	}
	LogMessage("Weather: %s fog on (%s, density %.2f%s)", g_sWeatherNames[look], name, density, flash);
	if (Fog_Stormy() && s_hLightning == null)
	{
		Lightning_Wait();
	}
	return true;
}

/** Takes a controller away. That happens at the end of the frame: renamed first, so nothing finds it again until then. */
static void Fog_Remove(const char[] name)
{
	int fog = Fog_Find(name);
	if (fog != -1)
	{
		DispatchKeyValue(fog, "targetname", FOG_GONE_NAME);
		RemoveEntity(fog);
	}
}

/** The fog that is up has lightning: the storm of the weather or of a theme. */
static bool Fog_Stormy()
{
	return s_eFogLook == Weather_Storm || (s_eFogLook == Weather_Theme && Theme_Has(Theme_Current(), THEME_LIGHTNING));
}

/** Shows one player the fog of a theme (themes_menu.sp), until Fog_PreviewEnd or the end of the map. */
void Fog_Preview(int client, ThemeId theme)
{
	Fog_PreviewEnd();
	if (theme != Theme_None && Theme_HasFog(theme) && !Fog_MapKeeps())
	{
		Fog_Make(Weather_Theme, theme, FOG_PREVIEW_NAME); // no room for it: a preview without fog
	}
	s_iFogPreview = client;
	s_eFogPreview = theme;
	Fog_Apply(client);
}

/** The player who looks at a theme alone, 0 for nobody. */
int Fog_PreviewClient()
{
	return s_iFogPreview;
}

/** The theme this player sees: the one they look at alone, else the map's. */
ThemeId Fog_ThemeSeen(int client)
{
	return client == s_iFogPreview ? s_eFogPreview : Theme_Current();
}

/** The player who looks at a theme alone has the fog of everyone else again. */
void Fog_PreviewEnd()
{
	int client = s_iFogPreview;
	s_iFogPreview = 0;
	if (client != 0 && Seasonal_IsHuman(client))
	{
		Fog_Apply(client);
	}
	Fog_Remove(FOG_PREVIEW_NAME);
}

/** Gives the player the fog of the weather, or the map's own back (`snow` off or no fog up). */
void Fog_Apply(int client)
{
	Theme_SkyFog(client);
	if (client == s_iFogPreview && g_bSnowSetting[client] && Fog_Find(FOG_PREVIEW_NAME) != -1)
	{
		s_bFogGiven[client] = true;
		SetVariantString(FOG_PREVIEW_NAME);
		AcceptEntityInput(client, "SetFogController");
		return;
	}
	if (s_eFogLook == Weather_None || !g_bSnowSetting[client] || client == s_iFogPreview)
	{
		Fog_Restore(client);
		return;
	}
	if (Fog_Controller(s_eFogLook) == -1)
	{
		return;
	}
	s_bFogGiven[client] = true;
	SetVariantString(s_sFogUp);
	AcceptEntityInput(client, "SetFogController");
}

/**
 * Puts the map's own fog back on the player: the map's master controller (the
 * one players start with), named for the input when it has no name, or a
 * controller without fog when the map has none.
 */
static void Fog_Restore(int client)
{
	if (!s_bFogGiven[client])
	{
		return; // never had a fog of ours on this map
	}
	s_bFogGiven[client] = false;
	char target[64];
	int named = Fog_Find(FOG_NONE_NAME);
	int mapFog = named;
	bool master = false;
	int fog = -1;
	while (named == -1 && (fog = FindEntityByClassname(fog, "env_fog_controller")) != -1)
	{
		GetEntPropString(fog, Prop_Data, "m_iName", target, sizeof(target));
		if (Fog_IsOurs(target))
		{
			continue;
		}
		// The game's pick: the first with the Master flag, else the first one.
		bool isMaster = (GetEntProp(fog, Prop_Data, "m_spawnflags") & 1) != 0;
		if (mapFog == -1 || (isMaster && !master))
		{
			mapFog = fog;
			master = isMaster;
		}
	}
	if (mapFog == -1)
	{
		mapFog = Fog_Controller(Weather_None);
		if (mapFog == -1)
		{
			return;
		}
	}
	GetEntPropString(mapFog, Prop_Data, "m_iName", target, sizeof(target));
	if (target[0] == '\0')
	{
		// Unnamed, so no map logic can target it: a name is safe to add.
		DispatchKeyValue(mapFog, "targetname", FOG_NONE_NAME);
		strcopy(target, sizeof(target), FOG_NONE_NAME);
	}
	SetVariantString(target);
	AcceptEntityInput(client, "SetFogController");
}

/** How often the storm has lightning: as set in the theme, normal for the weather. */
static int Lightning_Amount()
{
	if (s_eFogLook != Weather_Theme)
	{
		return THEME_AIR_NORMAL;
	}
	ThemeLook own;
	Look_Of(Theme_Current(), own);
	return own.air[0];
}

/** The storm's next lightning, at a random time. */
static void Lightning_Wait()
{
	int amount = Lightning_Amount();
	s_hLightning = CreateTimer(GetRandomFloat(s_flLightningGap[amount][0], s_flLightningGap[amount][1]), Timer_LightningRise, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_LightningRise(Handle timer)
{
	s_hLightning = null;
	if (Lightning_Blend(true))
	{
		s_hLightning = CreateTimer(LIGHTNING_HOLD, Timer_LightningFall, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

public Action Timer_LightningFall(Handle timer)
{
	s_hLightning = null;
	if (Lightning_Blend(false))
	{
		Lightning_Wait();
	}
	return Plugin_Stop;
}

/** The storm fog glides to the lightning's colour, or back to its own. False when the storm is over: the timers end. */
static bool Lightning_Blend(bool rise)
{
	int fog = Fog_Stormy() ? Fog_Find(s_sFogUp) : -1;
	if (fog == -1)
	{
		return false;
	}
	bool theme = s_eFogLook == Weather_Theme;
	ThemeLook own;
	Look_Of(Theme_Current(), own);
	int color[4] = { 0, 0, 0, 255 };
	for (int i = 0; i < 3; i++)
	{
		if (theme)
		{
			color[i] = Look_Within(own.fogColor[i] + (rise ? s_iThemeLightning[i] : 0), 0, 255);
		}
		else
		{
			color[i] = rise ? s_iLightningColor[i] : s_iStormColor[i];
		}
	}
	// The controller never sets its distance targets itself, so they are given with every blend.
	SetVariantFloat(theme ? own.fogStart : s_flFogStart[Weather_Storm]);
	AcceptEntityInput(fog, "SetStartDistLerpTo");
	SetVariantFloat(theme ? own.fogEnd : s_flFogEnd[Weather_Storm]);
	AcceptEntityInput(fog, "SetEndDistLerpTo");
	SetVariantColor(color);
	AcceptEntityInput(fog, "SetColorLerpTo");
	AcceptEntityInput(fog, "StartFogTransition");
	return true;
}
