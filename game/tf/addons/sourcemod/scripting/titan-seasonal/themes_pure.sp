// titan-seasonal: the pure part of the map themes (themes.sp, titantf/titan#330,
// #1768, #1917): the table of themes, which one a map gets, which maps are night already
// and the hours when Christmas week and New Year give every map Twilight. The idea and most skies, lights and fog colours
// are those of "[TF2] Themes" by J-Factor (GPL v3,
// https://forums.alliedmods.net/showthread.php?t=105608). Included by
// titan-seasonal.sp and by tests/test-titan-seasonal.sp (`bun run
// game:test:sm`). Needs <sourcemod> and newyear_pure.sp first.
//
// A new theme is one more line in each table of themes_table.sp, no other code; an
// admin's own mix and the saved presets are in themes_look.sp. The sky
// must be one that TF2 ships (materials/skybox) or one of g_sThemeOwnSkies. The only downloads are the six colour
// files of the original and small texts for the Pyroland sky and what falls (#1857).
//
// Not taken over from the original: Graphic Novel, Frag Video, Underwater and
// Nostalgia (a picture over the whole screen).

#define THEME_LIGHT_MAP   'm'  // the light the map was made with ("a" is black, "z" twice as bright)
#define THEME_SUN_DIM     130  // a map whose own sun is weaker than this is dark enough already
#define THEME_FOG_MAX     0.30 // at most this much fog at any distance, so nobody can hide in it
#define THEME_ITEM_FOG    2500.0 // a Weather Machine offers no theme whose fog is thickest nearer than this ...
#define THEME_ITEM_LIGHT  'i'  // ... and none darker than this, so players and robots stay easy to see
#define THEME_WEEK_DAYS   8    // Christmas week begins this many days before the new year: 24 December

enum ThemeId
{
	Theme_None = 0,
	Theme_Night,
	Theme_Storm,
	Theme_Foggy,
	Theme_Sunset,
	Theme_Blizzard,
	Theme_StormyNight,
	Theme_SnowyNight,
	Theme_MistyNight,
	Theme_Spooky,
	Theme_Twilight,
	Theme_Summer,
	Theme_Autumn,
	Theme_Frosty,
	Theme_Windy,
	Theme_GhostTown,
	Theme_Nightfall,
	Theme_DoubleCross,
	Theme_Rainy,
	Theme_RainyNight,
	Theme_SunShower,
	Theme_Fireflies,
	Theme_Dusk,
	Theme_Spring,
	Theme_Winter,
	Theme_HarvestNight,
	Theme_HalloweenNight,
	Theme_Pyroland,
	Theme_Rainbow,
	Theme_Island,
	Theme_Count
}

#define THEME_CHOICES     (view_as<int>(Theme_Count) + 1) // what an admin can pick: "none", every theme and "random"
#define THEME_RANDOM      view_as<int>(Theme_Count)       // another theme on every map
#define THEME_UNSET       -1                              // nobody chose
#define THEME_LIGHTNING   (1 << 0) // the soft lightning of the storm (weather_fog.sp)
#define THEME_SNOWS       (1 << 1) // our snow falls, where the map and the settings let it (weather.sp)
#define THEME_LEAVES      (1 << 2) // leaves fall around each player (weather_fall.sp)
#define THEME_RAINS       (1 << 3) // ... or rain
#define THEME_FIREFLIES   (1 << 4) // ... or fireflies are in the air
#define THEME_MIST        (1 << 5) // ... or low mist
#define THEME_DUST        (1 << 6) // ... or dust in the wind
#define THEME_COLOR_MOST  2        // colour files at once (themes_color.sp)

#include "themes_table.sp"
#include "themes_look.sp"

/** Parts of the names of night skies, of TF2's own and of the maps we run. */
static const char s_sNightSkies[][] =
{
	"night", "halloween", "black", "hell", "murky", "mannsylvania", "farmageddon",
	"stranded", "invasion2fort", "aquarius", "minecraftdusk"
};

/** The theme or the saved preset of that name, Theme_None when there is none ("none" itself is no theme). */
ThemeId Theme_ByName(const char[] name)
{
	for (int i = 1; i < view_as<int>(Theme_Count); i++)
	{
		if (StrEqual(name, g_sThemeNames[i], false))
		{
			return view_as<ThemeId>(i);
		}
	}
	int slot = name[0] == '\0' ? -1 : Look_PresetSlot(name);
	return slot == -1 ? Theme_None : view_as<ThemeId>(slot);
}

/** A sky that a theme, a mix or a preset can have. */
bool Theme_IsOurSky(const char[] sky)
{
	for (int i = 1; i < sizeof(g_sSkyNames); i++) // the first is the map's own
	{
		if (StrEqual(sky, g_sSkyNames[i], false))
		{
			return true;
		}
	}
	return false;
}

/**
 * The sky for the whole server, THEME_SKY_MAP for the map's own. A sky of our own needs
 * a download, so the server gets the closest one of the game and only players who have
 * the files see ours.
 */
void Theme_SkyForAll(ThemeId theme, char[] sky, int maxlen)
{
	ThemeLook look;
	Look_Of(theme, look);
	strcopy(sky, maxlen, look.sky);
	if (Theme_SkyIsOwn(theme))
	{
		strcopy(sky, maxlen, "sky_rainbow_01");
	}
}

/** The sky of this theme is one of our small downloads. */
bool Theme_SkyIsOwn(ThemeId theme)
{
	ThemeLook look;
	Look_Of(theme, look);
	for (int i = 0; i < sizeof(g_sThemeOwnSkies); i++)
	{
		if (StrEqual(look.sky, g_sThemeOwnSkies[i]))
		{
			return true;
		}
	}
	return false;
}

/** The choice of that name: a theme, a preset, "none" or "off" for the map's own look, "random"; THEME_UNSET for anything else. */
int Theme_ChoiceByName(const char[] name)
{
	if (StrEqual(name, "random", false))
	{
		return THEME_RANDOM;
	}
	if (StrEqual(name, "none", false) || StrEqual(name, "off", false))
	{
		return view_as<int>(Theme_None);
	}
	ThemeId theme = Theme_ByName(name);
	return theme == Theme_None ? THEME_UNSET : view_as<int>(theme);
}

/** The name of a choice for commands and the saved file. */
void Theme_ChoiceName(int choice, char[] name, int maxlen)
{
	name[0] = '\0';
	if (choice == THEME_RANDOM)
	{
		strcopy(name, maxlen, "random");
	}
	else if (choice != THEME_UNSET)
	{
		ThemeLook look;
		Look_Of(view_as<ThemeId>(choice), look);
		strcopy(name, maxlen, look.name);
	}
}

/** ... and for people. */
void Theme_ChoiceTitle(int choice, char[] title, int maxlen)
{
	strcopy(title, maxlen, choice == THEME_RANDOM ? "Random" : "nothing");
	if (choice != THEME_RANDOM && choice != THEME_UNSET)
	{
		ThemeLook look;
		Look_Of(view_as<ThemeId>(choice), look);
		strcopy(title, maxlen, look.title);
	}
}

/** What the date gives every server: Twilight, in Christmas week with snow. */
enum ThemeDate
{
	ThemeDate_None = 0,
	ThemeDate_Christmas,
	ThemeDate_NewYear
}

enum ThemeFrom
{
	ThemeFrom_Nobody = 0,
	ThemeFrom_Admin,     // for this map, by hand
	ThemeFrom_NewYear,   // Twilight on every server
	ThemeFrom_Christmas, // Twilight and snow on every server
	ThemeFrom_Map,       // saved for this map
	ThemeFrom_Every,     // saved for every map of this server
	ThemeFrom_Item       // a Weather Machine, until the map ends
}

/** Which choice a map gets, first to last: New Year's Twilight, an admin's for this map, Christmas week's Twilight, the one saved for the map, the one for every map, a Weather Machine's. */
int Theme_Choose(int hand, ThemeDate date, int saved, int every, int item, ThemeFrom &from)
{
	from = date == ThemeDate_NewYear ? ThemeFrom_NewYear : hand != THEME_UNSET ? ThemeFrom_Admin
		: date == ThemeDate_Christmas ? ThemeFrom_Christmas : saved != THEME_UNSET ? ThemeFrom_Map : every != THEME_UNSET ? ThemeFrom_Every
		: item != THEME_UNSET ? ThemeFrom_Item : ThemeFrom_Nobody;
	switch (from)
	{
		case ThemeFrom_Admin:
		{
			return hand;
		}
		case ThemeFrom_NewYear, ThemeFrom_Christmas:
		{
			return view_as<int>(Theme_Twilight);
		}
		case ThemeFrom_Map:
		{
			return saved;
		}
		case ThemeFrom_Every:
		{
			return every;
		}
		case ThemeFrom_Item:
		{
			return item;
		}
	}
	return view_as<int>(Theme_None);
}

/** A Weather Machine may offer this theme: it never hides players or robots, and it is not Night on a map that is night already. */
bool Theme_ForItem(ThemeId theme, bool mapNight)
{
	return theme > Theme_None && theme < Theme_Count && g_flThemeFogEnd[theme] >= THEME_ITEM_FOG
		&& g_iThemeLight[theme] >= THEME_ITEM_LIGHT && !(mapNight && theme == Theme_Night);
}

/** A theme for "random": `roll` is any number from 0 up. Never `last`, and no night on a map that is night already. */
ThemeId Theme_Random(int roll, ThemeId last, bool mapNight)
{
	ThemeId left[Theme_Count];
	int count = 0;
	for (int i = 1; i < view_as<int>(Theme_Count); i++)
	{
		ThemeId theme = view_as<ThemeId>(i);
		if (theme != last && !(mapNight && theme == Theme_Night))
		{
			left[count++] = theme;
		}
	}
	return left[roll % count];
}

/** The map's sky is a night sky already. */
bool Theme_IsNightSky(const char[] sky)
{
	if (StrContains(sky, "goldnight_01", false) != -1)
	{
		return false; // a bright evening in spite of its name
	}
	for (int i = 0; i < sizeof(s_sNightSkies); i++)
	{
		if (StrContains(sky, s_sNightSkies[i], false) != -1)
		{
			return true;
		}
	}
	return false;
}

/** The brightness in a light's "_light" value ("255 240 200 500" is 500), -1 when there is none. */
int Theme_SunBrightness(const char[] light)
{
	char parts[5][16];
	return ExplodeString(light, " ", parts, sizeof(parts), sizeof(parts[])) >= 4 ? StringToInt(parts[3]) : -1;
}

/** The light letter of a theme on a map with this sun (-1: no sun at all). A map that is dim keeps its own light, unless an admin wants it brighter. */
int Theme_LightFor(ThemeId theme, int sun)
{
	ThemeLook look;
	Look_Of(theme, look);
	return sun < THEME_SUN_DIM && !(Theme_IsOwn(theme) && look.light > THEME_LIGHT_MAP) ? THEME_LIGHT_MAP : look.light;
}

/**
 * The letter the map really gets. The four dark steps are darker than their own letter:
 * most of what looks sunny is in the exposure and the colours, so a night needs all three (#1857).
 */
stock int Theme_LightStyle(int light)
{
	switch (light)
	{
		case 'h': return 'd';
		case 'i': return 'e';
		case 'j': return 'g';
		case 'k': return 'j';
	}
	return light;
}

/** The most exposure of a step, 0.0 to leave it to the map. The game makes a dark picture up to twice as bright, which turns a night back into a day. */
stock float Theme_LightExposure(int light)
{
	switch (light)
	{
		case 'h': return 0.45;
		case 'i': return 0.55;
		case 'j': return 0.70;
		case 'k': return 0.90;
	}
	return 0.0;
}

/** The exposure under a limit: the map's own (0.0: it has none, so the game's) when that is lower. */
stock float Theme_ExposureUnder(float own, float game, float limit)
{
	float value = own > 0.0 ? own : game;
	return value < limit ? value : limit;
}

/** The theme has a fog of its own; without one the map's stays. */
bool Theme_HasFog(ThemeId theme)
{
	ThemeLook look;
	Look_Of(theme, look);
	return look.fogDensity > 0.0;
}

/**
 * A Slender map keeps its own fog, whatever the theme or the weather is: Slender Fortress reads how far a boss
 * sees a player, and a player a boss, from the end of that player's fog. By name, as slender_.cfg starts the mode.
 */
bool Theme_KeepsMapFog(const char[] map)
{
	return StrContains(map, "slender_", false) == 0;
}

/** The names of the colour files of a theme. Returns how many. */
int Theme_ColorFiles(ThemeId theme, char files[THEME_COLOR_MOST][16])
{
	ThemeLook look;
	Look_Of(theme, look);
	return look.colors[0] == '\0' ? 0 : ExplodeString(look.colors, " ", files, sizeof(files), sizeof(files[]));
}

/** The file of a colour name, without its folder. A file that changes gets a new name: games and the download server keep what they have. */
stock void Theme_ColorFile(const char[] name, char[] file, int maxlen)
{
	strcopy(file, maxlen, name);
	for (int i = 0; i < sizeof(g_sThemeColorFiles); i++)
	{
		if (StrEqual(name, g_sThemeColorFiles[i]))
		{
			strcopy(file, maxlen, g_sThemeColorPaths[i]);
		}
	}
}

/** The theme has this extra (THEME_LIGHTNING, THEME_SNOWS and so on). */
bool Theme_Has(ThemeId theme, int extra)
{
	ThemeLook look;
	Look_Of(theme, look);
	for (int i = 0; i < THEME_AIRS; i++)
	{
		if ((extra & (1 << i)) && look.air[i] > 0)
		{
			return true;
		}
	}
	return false;
}

/** One step of the light from `now` to `goal`. */
int Theme_LightStep(int now, int goal)
{
	return now == goal ? now : now < goal ? now + 1 : now - 1;
}

/** The hours of New Year on every server: from an hour before the first midnight in the world until the last show is over. */
void Theme_NightWindow(int now, int &from, int &until)
{
	int utc = NY_DaysFromCivil(NY_YearNear(now), 1, 1) * 86400;
	from = utc - (NY_FIRST_ZONE + 1) * 3600;
	until = utc - NY_LAST_ZONE * 3600 + NY_LINGER_MAX;
}

/** New Year is on: every map has Twilight, one that is running already too. */
bool Theme_NightHours(int now)
{
	int from, until;
	Theme_NightWindow(now, from, until);
	return now >= from && now < until;
}

/** The hours of Christmas week on every server: from 24 December 00:00 UTC until New Year takes over. */
void Theme_WeekWindow(int now, int &from, int &until)
{
	int last;
	Theme_NightWindow(now, until, last);
	from = (NY_DaysFromCivil(NY_YearNear(now), 1, 1) - THEME_WEEK_DAYS) * 86400;
}

/** What the date gives every server now; `newYear` and `week`: the settings that turn each of them off. */
ThemeDate Theme_DateAt(int now, bool newYear, bool week)
{
	if (Theme_NightHours(now))
	{
		return newYear ? ThemeDate_NewYear : ThemeDate_None;
	}
	int from, until;
	Theme_WeekWindow(now, from, until);
	return week && now >= from && now < until ? ThemeDate_Christmas : ThemeDate_None;
}

/** How much snow Christmas week has on a map: all there is, on MvM maps as much as the setting allows. */
int Theme_WeekSnow(bool mvm, int mvmMost)
{
	return mvm ? mvmMost : THEME_AIR_MOST;
}

/** A weather that was set by hand counts: all of them wait for New Year, and a Weather Machine's for Christmas week too. */
bool Theme_HandWeather(bool set, bool admin, ThemeDate date)
{
	return set && (date == ThemeDate_None || (admin && date == ThemeDate_Christmas));
}
