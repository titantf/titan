// titan-seasonal: falling leaves, rain, fireflies, mist, dust and a theme's snow
// (titantf/titan#1857), included before weather.sp. The numbers are in
// weather_fall_pure.sp, the entities in weather_fall_stack.sp.
//
// Built like the bigger flakes of weather_snow.sp: for each player one env_smokestack
// for each kind, over their head and sent to them only, never more than FALL_ALL
// pieces alive. A theme has one kind, an admin's mix can have more. It is no
// func_precipitation: one over a whole map crashed games (AttackonTeufort/AOT#94),
// and its rain has no limit.
//
// The snow here is for themes where snowfall.sp has no snow to give: a server or a map
// without its boxes, a heavy fall, and an admin who looks at a theme alone.
//
// The pictures are TF2's own; the small files that name them come from our
// download server. A game that fetches no materials would show checkers, so its
// player gets nothing (Fall_HasFiles asks once a map).
//
// It stops under a roof, while the player is dead, with the `snow` setting off and
// in Low Performance Mode. The rain can be heard, softly, and softer indoors.
// titan_weather_fall 0 turns it off, and so does snowwatch.sp when players drop.

#define FALL_SECONDS     0.2
#define FALL_FLIPS       5      // readings of the sky in a row, so a doorway does not flicker
#define FALL_SOUND       "ambient/rain.wav" // TF2's own, it loops
#define FALL_ASKED       (1 << 0)
#define FALL_DOWNLOADS   (1 << 1) // cl_allowdownload
#define FALL_MATERIALS   (1 << 2) // cl_downloadfilter

static ConVar s_cvFall;          // titan_weather_fall
static const float s_flFallLoud[] = { 0.0, 0.14, 0.22, 0.30 };  // the rain for light, normal and heavy
static const float s_flFallQuiet[] = { 0.0, 0.05, 0.08, 0.11 }; // ... under a roof
static int s_iFallAmount[Fall_Count];         // what falls on this map: 0 off, 1 light, 2 normal, 3 heavy
static int s_iFallRates[Fall_Count];          // ... in pieces a second
static int s_iFallLimit = FALL_ALL;           // the most pieces around one player
static bool s_bFallAny;                       // ... and whether anything does
static int s_iFallGuest;                      // the admin who looks at a theme alone, 0 = nobody
static int s_iFallGuestAmount[Fall_Count];
static int s_iFallGuestRates[Fall_Count];
static bool s_bFallReady[Fall_Count]; // its material is on this server and precached
static Handle s_hFallTimer;
static bool s_bFallOutside[MAXPLAYERS + 1]; // the settled sky reading
static int s_iFallFlip[MAXPLAYERS + 1] = { -1, ... }; // readings in a row against it; -1 = no reading yet
static int s_iFallFiles[MAXPLAYERS + 1];    // FALL_ASKED and what the game answered
static float s_flFallVolume[MAXPLAYERS + 1]; // of the rain they hear, 0 = none

void Fall_Init()
{
	s_cvFall = CreateConVar("titan_weather_fall", "1",
		"1 = leaves, rain, fireflies, mist, dust and snowflakes are around each player in the themes that have them, and rain with sm_weather rain (titantf/titan#1857). Goes off with the snow when players drop.",
		_, true, 0.0, true, 1.0);
	FallStack_Init();
	s_cvFall.AddChangeHook(OnWeatherHolidayChanged);
	HookEvent("player_death", Event_FallDeath);
}

void Fall_OnMapStart()
{
	s_bFallAny = false; // a running timer stops itself unless something falls on the new map too
	s_iFallGuest = 0;
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		s_iFallAmount[i] = 0;
		s_iFallRates[i] = 0;
	}
	FallStack_OnMapStart();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_iFallFlip[client] = -1;
		s_iFallFiles[client] = 0;
		s_flFallVolume[client] = 0.0;
	}
	PrecacheSound(FALL_SOUND);
	char path[PLATFORM_MAX_PATH];
	for (int i = 1; i < view_as<int>(Fall_Count); i++)
	{
		if (g_sFallPicture[i][0] == '\0') // the game's own file
		{
			s_bFallReady[i] = PrecacheModel(g_sFallMaterial[i], true) > 0;
			continue;
		}
		Format(path, sizeof(path), "materials/%s", g_sFallMaterial[i]);
		AddFileToDownloadsTable(path);
		s_bFallReady[i] = Fall_Write(view_as<FallKind>(i), path) && PrecacheModel(g_sFallMaterial[i], true) > 0;
	}
}

/** The material file is on this server too, the same text as on the download server. */
static bool Fall_Write(FallKind kind, const char[] path)
{
	static const char folders[][] = { "materials", "materials/titan", "materials/titan/themes" };
	if (FileExists(path))
	{
		return true;
	}
	for (int i = 0; i < sizeof(folders); i++)
	{
		if (!DirExists(folders[i]))
		{
			CreateDirectory(folders[i], FPERM_U_READ | FPERM_U_WRITE | FPERM_U_EXEC | FPERM_G_READ | FPERM_G_EXEC | FPERM_O_READ | FPERM_O_EXEC);
		}
	}
	char text[384];
	Fall_MaterialText(kind, text, sizeof(text));
	File file = OpenFile(path, "wb");
	bool done = file != null && file.WriteString(text, false);
	delete file;
	if (!done)
	{
		LogError("Weather: cannot write %s, so no %s on this server", path, g_sFallNames[kind]);
	}
	return done;
}

/** This kind may fall on this server now. */
bool Fall_Can(FallKind kind)
{
	return kind != Fall_None && s_cvFall != null && s_cvFall.BoolValue && s_bFallReady[kind] && !SnowWatch_Blocked();
}

/** What is in the air in a theme, how much of each kind; its snow is not in it. */
void Fall_OfTheme(ThemeId theme, int amounts[Fall_Count])
{
	ThemeLook look;
	Look_Of(theme, look);
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		amounts[i] = i > 0 && i <= view_as<int>(Fall_Dust) ? look.air[THEME_AIR_LEAVES + i - 1] : 0;
	}
}

/** This kind falls on this map. */
bool Fall_Falls(FallKind kind)
{
	return s_iFallAmount[kind] > 0;
}

/** ... or any. */
bool Fall_Any()
{
	return s_bFallAny;
}

/** Lets these amounts fall on the map (cheap when nothing changed); `boxes`: with TF2's own snowfall. */
void Fall_Set(const int amounts[Fall_Count], bool boxes)
{
	int limit = boxes ? FALL_WITH_SNOW : FALL_ALL;
	bool same = limit == s_iFallLimit;
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		same = same && amounts[i] == s_iFallAmount[i];
	}
	if (same)
	{
		return;
	}
	bool had = s_bFallAny;
	s_iFallLimit = limit;
	Fall_Rates(s_iFallGuestAmount, s_iFallGuestRates, limit);
	s_bFallAny = false;
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		s_iFallAmount[i] = amounts[i];
		s_bFallAny = s_bFallAny || amounts[i] > 0;
	}
	Fall_Rates(s_iFallAmount, s_iFallRates, limit);
	int gone = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client != s_iFallGuest)
		{
			gone += Fall_Trim(client, s_iFallRates);
			if (!s_bFallAny && Seasonal_IsHuman(client))
			{
				Fall_Hear(client, 0.0); // the timer ends without another look at the players
			}
		}
	}
	if (!s_bFallAny && !had) // only the limit is another
	{
		return;
	}
	if (!s_bFallAny)
	{
		LogMessage("Weather: nothing falls any more (%d entities removed)", gone);
		return;
	}
	Fall_Start();
	char text[160];
	int most = 0;
	for (int i = 1; i < view_as<int>(Fall_Count); i++)
	{
		if (s_iFallAmount[i] > 0)
		{
			Format(text, sizeof(text), "%s%s%s (%s)", text, text[0] == '\0' ? "" : ", ", g_sFallNames[i], g_sLookAmounts[s_iFallAmount[i]]);
			most += SnowFlake_Most(s_iFallRates[i], g_iFallSpeed[i], g_iFallLength[i]);
		}
	}
	LogMessage("Weather: %s on (at most %d pieces around each player, at most %d players)", text, most, FallStack_Max());
}

/** Shows one admin what falls in a theme, with its snow; the others keep what the map has. */
void Fall_Preview(int client, const int amounts[Fall_Count])
{
	s_iFallGuest = client;
	g_bSnowSkip[client] = true; // the bigger flakes of the map are not in the theme
	Snow_Update(client);
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		s_iFallGuestAmount[i] = amounts[i];
	}
	Fall_Rates(s_iFallGuestAmount, s_iFallGuestRates, s_iFallLimit);
	Fall_Trim(client, s_iFallGuestRates);
	Fall_Start();
	Fall_Update(client);
}

/** They have what falls on the map again. */
void Fall_PreviewEnd()
{
	int client = s_iFallGuest;
	s_iFallGuest = 0;
	if (client != 0)
	{
		g_bSnowSkip[client] = false;
		Snow_Update(client);
		Fall_Update(client);
	}
}

/** The timer ends itself once nothing falls. */
static void Fall_Start()
{
	if (s_hFallTimer == null)
	{
		s_hFallTimer = CreateTimer(FALL_SECONDS, Timer_Fall, _, TIMER_REPEAT);
	}
}

public Action Timer_Fall(Handle timer)
{
	if (!s_bFallAny && s_iFallGuest == 0)
	{
		s_hFallTimer = null;
		return Plugin_Stop;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Fall_Update(client);
	}
	return Plugin_Continue;
}

/** Starts, moves or stops what falls around this player to match the weather, their settings, life and sky. */
void Fall_Update(int client)
{
	bool guest = client != 0 && client == s_iFallGuest;
	// Never together with the bigger flakes of weather_snow.sp.
	if ((!s_bFallAny && !guest) || (Snow_Falling() && !g_bSnowSkip[client]) || !Seasonal_IsHuman(client) || !g_bSnowSetting[client] || g_bLowPerformance[client])
	{
		Fall_Remove(client);
		return;
	}
	int rates[Fall_Count];
	bool any = false;
	for (int i = 0; i < view_as<int>(Fall_Count); i++)
	{
		rates[i] = guest ? s_iFallGuestRates[i] : s_iFallRates[i];
		any = any || rates[i] > 0;
	}
	Fall_Trim(client, rates);
	if (!any)
	{
		Fall_Hear(client, 0.0);
		return;
	}
	bool outside = IsPlayerAlive(client) && Fall_Outside(client);
	int rain = guest ? s_iFallGuestAmount[Fall_Rain] : s_iFallAmount[Fall_Rain];
	Fall_Hear(client, outside ? s_flFallLoud[rain] : s_flFallQuiet[rain]);
	if (!outside)
	{
		Fall_Stop(client);
		return;
	}
	float eye[3], spot[3], at[3];
	GetClientEyePosition(client, eye);
	Fall_Spot(client, eye, spot);
	for (int i = 1; i < view_as<int>(Fall_Count); i++)
	{
		FallKind kind = view_as<FallKind>(i);
		if (rates[i] == 0)
		{
			continue;
		}
		if (g_sFallPicture[i][0] != '\0' && !Fall_HasFiles(client))
		{
			Fall_Emit(client, kind, false);
			continue;
		}
		at[0] = spot[0];
		at[1] = spot[1];
		at[2] = eye[2] + g_flFallUp[i];
		at[2] = at[2] > spot[2] ? spot[2] : at[2];
		Fall_Put(client, kind, rates[i], at);
	}
}

/** The player's game fetches our materials. Asked once a map; no until it has answered. */
bool Fall_HasFiles(int client)
{
	if (s_iFallFiles[client] == 0)
	{
		s_iFallFiles[client] = FALL_ASKED;
		QueryClientConVar(client, "cl_allowdownload", Query_Fall);
		QueryClientConVar(client, "cl_downloadfilter", Query_Fall);
	}
	return s_iFallFiles[client] == (FALL_ASKED | FALL_DOWNLOADS | FALL_MATERIALS);
}

public void Query_Fall(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result == ConVarQuery_Okay && Fall_Fetches(cvarName, cvarValue))
	{
		s_iFallFiles[client] |= StrEqual(cvarName, "cl_allowdownload", false) ? FALL_DOWNLOADS : FALL_MATERIALS;
		Theme_SkyOwn(client); // now they may see a sky of our own
	}
}

/** The rain in the player's ears, only for them. */
static void Fall_Hear(int client, float volume)
{
	float now = s_flFallVolume[client];
	if (volume == now)
	{
		return;
	}
	s_flFallVolume[client] = volume;
	if (volume == 0.0)
	{
		StopSound(client, SNDCHAN_STATIC, FALL_SOUND);
		return;
	}
	EmitSoundToClient(client, FALL_SOUND, client, SNDCHAN_STATIC, SNDLEVEL_NORMAL, now == 0.0 ? SND_NOFLAGS : SND_CHANGEVOL, volume);
}

/** Open sky above the player's eyes, settled over FALL_FLIPS readings. */
static bool Fall_Outside(int client)
{
	float eye[3], skyZ;
	GetClientEyePosition(client, eye);
	bool open = Sky_IsOpenAbove(eye, MASK_SOLID_BRUSHONLY, skyZ);
	if (s_iFallFlip[client] < 0)
	{
		s_bFallOutside[client] = open;
	}
	s_iFallFlip[client] = open == s_bFallOutside[client] ? 0 : s_iFallFlip[client] + 1;
	if (s_iFallFlip[client] >= FALL_FLIPS)
	{
		s_bFallOutside[client] = open;
		s_iFallFlip[client] = 0;
	}
	return s_bFallOutside[client];
}

/**
 * Where it starts: in front of the player and ahead of where they run, else just
 * in front, else over their head. The first spot they can see that has open sky,
 * so nothing falls in the room behind the next wall. at[2] is the highest it may be.
 */
static void Fall_Spot(int client, const float eye[3], float at[3])
{
	float angles[3], velocity[3], ahead[2], skyZ;
	GetClientEyeAngles(client, angles);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", velocity);
	for (int step = 0; step < 3; step++)
	{
		at = eye;
		if (step < 2)
		{
			SnowFlake_Ahead(angles[1], velocity, step == 0, ahead);
			at[0] += ahead[0];
			at[1] += ahead[1];
			TR_TraceRayFilter(eye, at, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Sky_TraceWorldOnly);
			if (TR_DidHit())
			{
				continue;
			}
		}
		skyZ = eye[2] + SKY_UP;
		if (Sky_IsOpenAbove(at, MASK_SOLID_BRUSHONLY, skyZ))
		{
			break;
		}
	}
	at[2] = skyZ - SNOW_SKY_GAP;
}

/** ... and all of them, with the sound. */
static void Fall_Remove(int client)
{
	if (Seasonal_IsHuman(client))
	{
		Fall_Hear(client, 0.0);
	}
	for (int i = 1; i < view_as<int>(Fall_Count); i++)
	{
		Fall_Drop(client, view_as<FallKind>(i));
	}
}

/** player_spawn: read the sky again at once. */
void Fall_OnSpawn(int client)
{
	if (client > 0 && client <= MaxClients)
	{
		s_iFallFlip[client] = -1;
	}
}

public void Event_FallDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && !(event.GetInt("death_flags") & SNOW_DEATH_FEIGN))
	{
		Fall_Stop(client);
	}
}

void Fall_OnClientDisconnect(int client)
{
	if (client == s_iFallGuest)
	{
		s_iFallGuest = 0;
	}
	Fall_Remove(client);
	s_iFallFlip[client] = -1;
	s_iFallFiles[client] = 0;
	s_flFallVolume[client] = 0.0;
}
