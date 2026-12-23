// titan-hud: the worn title above the player's head (#945). The title in the
// loadout's Title slot (snapshot `profile.title.name`, cached in ranks) floats
// over the head with a point_worldtext (include/titan/common/worldtext.inc),
// like the legend names over Return of the Legends robots:
// - "TF2 Build" with its outline, turned to the viewer and parented to the
//   player, one entity per title; its height and size follow the player's size
//   and crouch (#1445, overhead-size.sp);
// - the title's own colour (its first run), made lighter until it reads on
//   black at 4.5:1 (Hud_TitleColor), white without one; no team colour; a
//   title with a gradient (#1343: the snapshot's `profile.title.gradient`,
//   the same look the site draws; the Titan+ title, each title of the day or
//   a title's own) shimmers instead (the shared helper in
//   include/titan/common/shimmer.inc). A sweep goes letter by letter: one
//   entity per letter, each its own colour along the gradient, which moves
//   left to right each tick (#1321, overhead-letters.sp); a pulse turns the
//   whole title through the stops;
// - sent only to players within 2500 units (x1000 maps are wide), to the
//   wearer only in third person or while taunting (in first person it would
//   sit in their view), never to a spectator watching through the wearer's
//   eyes; removed while they are cloaked, disguised or invisible (#1446);
// - dimmed to alpha 170 for 3 s after dealing or taking damage, so it never
//   hides a fight;
// - removed on death, team change and disconnect, made again on spawn;
// - each minute one log line per title: who wears it and how many players it
//   was sent to (proof that titles are drawn, #945), and its gradient if any
//   (letter by letter with its letter count, or pulsing; its colours and loop).
// Off on Slender Fortress, where floating text would give hiding players away.
// The host of an event running on this server shows "Event host" in the role's
// blue here instead of their title while it runs (event-host.sp, #836).

#define OVERHEAD_RANGE      2500.0
#define OVERHEAD_TICK       0.2
#define OVERHEAD_DIM_TIME   3.0
#define OVERHEAD_DIM_ALPHA  170
#define OVERHEAD_LOG_TICKS  300     // 60 s of OVERHEAD_TICK
#define OBS_MODE_IN_EYE     4
#define OVERHEAD_PLUS_TITLE "Titan+"

int g_iOverhead[MAXPLAYERS + 1] = {INVALID_ENT_REFERENCE, ...};
int g_iOverheadOwner[TITAN_ENTITY_SLOTS];
int g_iOverheadRgb[MAXPLAYERS + 1][3];
int g_iOverheadAlpha[MAXPLAYERS + 1];
int g_iOverheadSent[MAXPLAYERS + 1][3];   // the r, g, b last sent, so a still colour is not resent
char g_sOverheadText[MAXPLAYERS + 1][64];
int g_iOverheadGradMode[MAXPLAYERS + 1];                              // TITAN_GRADIENT_*, from the snapshot
int g_iOverheadGradStops[MAXPLAYERS + 1][TITAN_GRADIENT_STOPS_MAX];   // 0xRRGGBB
int g_iOverheadGradCount[MAXPLAYERS + 1];
float g_flOverheadGradPeriod[MAXPLAYERS + 1];
float g_flOverheadDimUntil[MAXPLAYERS + 1];
bool g_bOverheadShown[MAXPLAYERS + 1];
bool g_bOverheadNear[MAXPLAYERS + 1][MAXPLAYERS + 1];   // [owner][viewer], each tick
bool g_bOverheadSent[MAXPLAYERS + 1][MAXPLAYERS + 1];   // [owner][viewer], since the last log line
int g_iOverheadLogTick;

/** The title entity of `client`, or -1. */
static int Overhead_Entity(int client)
{
	return EntRefToEntIndex(g_iOverhead[client]);
}

void Overhead_Remove(int client)
{
	OverheadLetters_Remove(client);
	int text = Overhead_Entity(client);
	if (text > MaxClients)
	{
		if (Titan_EntSlot(text))
		{
			g_iOverheadOwner[text] = 0;
		}
		RemoveEntity(text);
	}
	g_iOverhead[client] = INVALID_ENT_REFERENCE;
	g_bOverheadShown[client] = false;
	g_sOverheadText[client][0] = '\0';
	Unusual_Remove(client);
}

void Overhead_ResetClient(int client)
{
	Overhead_Remove(client);
	g_flOverheadDimUntil[client] = 0.0;
	g_iOverheadRgb[client][0] = g_iOverheadRgb[client][1] = g_iOverheadRgb[client][2] = 255;
	g_iOverheadGradMode[client] = TITAN_GRADIENT_NONE;
	g_iOverheadGradCount[client] = 0;
	for (int i = 0; i <= MaxClients; i++)
	{
		g_bOverheadNear[client][i] = false;
		g_bOverheadNear[i][client] = false;
		g_bOverheadSent[client][i] = false;
		g_bOverheadSent[i][client] = false;
	}
}

/** Cache the title colour and gradient from the profile (Cache_Profile). */
void Overhead_LoadColor(int client)
{
	char spec[128];
	if (!TitanAPI_GetString(client, "profile.title.gradient", spec, sizeof(spec)))
	{
		spec[0] = '\0';
	}
	g_iOverheadGradMode[client] = Titan_ParseGradient(spec, g_iOverheadGradStops[client],
		g_iOverheadGradCount[client], g_flOverheadGradPeriod[client]);

	char hex[32];
	if (!TitanAPI_GetString(client, "profile.title.color", hex, sizeof(hex)))
	{
		hex[0] = '\0';
	}
	int rgb[3];
	Hud_TitleColor(hex, rgb);
	g_iOverheadRgb[client][0] = rgb[0];
	g_iOverheadRgb[client][1] = rgb[1];
	g_iOverheadRgb[client][2] = rgb[2];
}

static bool Overhead_Wanted(int client)
{
	return Hud_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2
		&& (g_Cache[client].ranks[0] != '\0' || EventHost_Is(client)) && !Hud_IsSF2() && !Titan_IsHidden(client);
}

static int Overhead_Alpha(int client)
{
	return GetGameTime() < g_flOverheadDimUntil[client] ? OVERHEAD_DIM_ALPHA : 255;
}

/**
 * The gradient of `client`'s title (#1343): the snapshot's, else the Titan+
 * set on the Titan+ title (an API from before #1343). Its mode
 * (TITAN_GRADIENT_*); none while the Event host role shows.
 */
static int Overhead_Gradient(int client, int stops[TITAN_GRADIENT_STOPS_MAX], int &count, float &period)
{
	count = 0;
	period = TITAN_SHIMMER_PERIOD;
	if (EventHost_Is(client))
	{
		return TITAN_GRADIENT_NONE;
	}
	int mode = g_iOverheadGradMode[client];
	if (mode != TITAN_GRADIENT_NONE)
	{
		count = g_iOverheadGradCount[client];
		period = g_flOverheadGradPeriod[client];
		for (int i = 0; i < count; i++)
		{
			stops[i] = g_iOverheadGradStops[client][i];
		}
		return mode;
	}
	if (StrEqual(g_Cache[client].ranks, OVERHEAD_PLUS_TITLE))
	{
		return Titan_PlusGradient(stops, count, period);
	}
	return TITAN_GRADIENT_NONE;
}

/** The kind of gradient of `client`'s title (TITAN_GRADIENT_*). */
static int Overhead_Shimmer(int client)
{
	int stops[TITAN_GRADIENT_STOPS_MAX], count;
	float period;
	return Overhead_Gradient(client, stops, count, period);
}

/** The colour of `client`'s title gradient now at `centre` (0 left .. 1 right) of the word. */
void Overhead_GradientColor(int client, float centre, int rgb[3])
{
	int stops[TITAN_GRADIENT_STOPS_MAX], count;
	float period;
	int mode = Overhead_Gradient(client, stops, count, period);
	Titan_GradientColor(mode, stops, count, period, GetGameTime(), centre, rgb);
}

/** The text over the head: the Event host role while it runs, else the worn title. */
static void Overhead_Text(int client, char[] text, int maxlen)
{
	if (EventHost_Is(client))
	{
		strcopy(text, maxlen, EVENT_HOST_TEXT);
	}
	else
	{
		strcopy(text, maxlen, g_Cache[client].ranks);
	}
}

/** The colour over the head: the role's blue, the shimmer now, or the title's colour, at `alpha`. */
static void Overhead_Color(int client, int alpha, int color[4])
{
	int rgb[3];
	int shimmer = Overhead_Shimmer(client);
	if (EventHost_Is(client))
	{
		EventHost_Rgb(rgb);
	}
	else if (shimmer != TITAN_GRADIENT_NONE)
	{
		Overhead_GradientColor(client, 0.0, rgb);
	}
	else
	{
		rgb[0] = g_iOverheadRgb[client][0];
		rgb[1] = g_iOverheadRgb[client][1];
		rgb[2] = g_iOverheadRgb[client][2];
	}
	color[0] = rgb[0];
	color[1] = rgb[1];
	color[2] = rgb[2];
	color[3] = alpha;
}

/** Remember the colour last sent to `client`'s title. */
static void Overhead_Sent(int client, const int color[4])
{
	g_iOverheadSent[client][0] = color[0];
	g_iOverheadSent[client][1] = color[1];
	g_iOverheadSent[client][2] = color[2];
	g_iOverheadAlpha[client] = color[3];
}

/**
 * Make, update or remove the title of `client` to match the cache. Called on
 * spawn, when the profile changes and when the player is fully in. Text and
 * colour are sent to the entity only when they changed.
 */
void Overhead_Update(int client)
{
	if (!Overhead_Wanted(client))
	{
		Overhead_Remove(client);
		return;
	}
	int color[4];
	Overhead_Color(client, Overhead_Alpha(client), color);
	char message[64];
	Overhead_Text(client, message, sizeof(message));
	int shimmer = Overhead_Shimmer(client);
	int text = Overhead_Entity(client);
	// Letter by letter for a sweep (#1321, #1343): a new set when the text or
	// the kind changes, or the first letter is gone.
	bool letters = OverheadLetters_Count(client) > 0;
	bool sweep = shimmer == TITAN_GRADIENT_SWEEP;
	if (letters != sweep
		|| (letters && (text <= MaxClients || !StrEqual(g_sOverheadText[client], message))))
	{
		Overhead_Remove(client);
		text = -1;
	}
	if (text <= MaxClients)
	{
		OverheadSize_Read(client);
	}
	if (text <= MaxClients && sweep && OverheadLetters_Create(client, message, color[3]))
	{
		strcopy(g_sOverheadText[client], sizeof(g_sOverheadText[]), message);
		Overhead_Sent(client, color);
		return;
	}
	if (OverheadLetters_Count(client) > 0)
	{
		OverheadLetters_Paint(client, color[3]);
		Overhead_Sent(client, color);
		return;
	}
	if (text <= MaxClients)
	{
		text = Titan_CreateWorldText(client, message, OverheadSize_Height(client), OverheadSize_Text(client), color);
		if (text <= 0 || !Titan_EntSlot(text))
		{
			if (text > 0)
			{
				RemoveEntity(text);
			}
			return;
		}
		g_iOverheadOwner[text] = client;
		SDKHook(text, SDKHook_SetTransmit, Overhead_Transmit);
		g_iOverhead[client] = EntIndexToEntRef(text);
		strcopy(g_sOverheadText[client], sizeof(g_sOverheadText[]), message);
		Overhead_Sent(client, color);
		return;
	}
	if (!StrEqual(g_sOverheadText[client], message))
	{
		Titan_SetWorldTextMessage(text, message);
		strcopy(g_sOverheadText[client], sizeof(g_sOverheadText[]), message);
	}
	Titan_SetWorldTextColor(text, color);
	Overhead_Sent(client, color);
}

/** Respawn: a fresh entity on the (maybe new) player model, one frame later. */
void Overhead_OnSpawn(int client)
{
	Overhead_Remove(client);
	RequestFrame(Frame_OverheadSpawn, GetClientUserId(client));
}

public void Frame_OverheadSpawn(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		Overhead_Update(client);
	}
}

/** player_death: gone while dead (a Dead Ringer fake death: the cloak took it already). */
void Overhead_OnDeath(Event event, int client)
{
	if (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)
	{
		return;
	}
	Overhead_Remove(client);
}

/** player_hurt: both sides of the hit are dimmed for 3 s. */
void Overhead_OnHurt(Event event)
{
	float until = GetGameTime() + OVERHEAD_DIM_TIME;
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (victim > 0)
	{
		g_flOverheadDimUntil[victim] = until;
	}
	if (attacker > 0 && attacker != victim)
	{
		g_flOverheadDimUntil[attacker] = until;
	}
}

/**
 * Every 0.2 s: who may see each title (viewers within range and not watching
 * through the wearer's eyes), the wearer's size (#1445), the combat dim and the
 * next shimmer colour (#1256). The transmit hook only reads these flags.
 */
public Action Timer_Overhead(Handle timer)
{
	float origin[MAXPLAYERS + 1][3];
	bool viewer[MAXPLAYERS + 1];
	for (int i = 1; i <= MaxClients; i++)
	{
		viewer[i] = Hud_IsHuman(i);
		if (viewer[i])
		{
			GetClientAbsOrigin(i, origin[i]);
		}
	}
	float range = OVERHEAD_RANGE * OVERHEAD_RANGE;
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		int text = Overhead_Entity(owner);
		if (text <= MaxClients)
		{
			g_bOverheadShown[owner] = false;
			continue;
		}
		g_bOverheadShown[owner] = viewer[owner] && IsPlayerAlive(owner);
		if (!g_bOverheadShown[owner])
		{
			continue;
		}
		if (Titan_IsHidden(owner)) // the condition hook took it already; a net for a missed one
		{
			Overhead_Remove(owner);
			continue;
		}
		OverheadSize_Follow(owner, text);
		for (int v = 1; v <= MaxClients; v++)
		{
			if (v == owner)
			{
				g_bOverheadNear[owner][v] = Overhead_ThirdPerson(owner);
				continue;
			}
			g_bOverheadNear[owner][v] = viewer[v]
				&& GetVectorDistance(origin[owner], origin[v], true) <= range
				&& !Overhead_InEyes(v, owner);
		}
		if (OverheadLetters_Count(owner) > 0)
		{
			OverheadLetters_Paint(owner, Overhead_Alpha(owner));
			continue;
		}
		int color[4];
		Overhead_Color(owner, Overhead_Alpha(owner), color);
		if (color[3] != g_iOverheadAlpha[owner] || color[0] != g_iOverheadSent[owner][0]
			|| color[1] != g_iOverheadSent[owner][1] || color[2] != g_iOverheadSent[owner][2])
		{
			Titan_SetWorldTextColor(text, color);
			Overhead_Sent(owner, color);
		}
	}
	Unusual_Tick(origin, viewer);
	if (++g_iOverheadLogTick >= OVERHEAD_LOG_TICKS)
	{
		g_iOverheadLogTick = 0;
		Overhead_LogSent();
	}
	return Plugin_Continue;
}

/** The wearer sees their own title only from outside: third person or a taunt. */
static bool Overhead_ThirdPerson(int client)
{
	return GetEntProp(client, Prop_Send, "m_nForceTauntCam") != 0
		|| TF2_IsPlayerInCondition(client, TFCond_Taunting);
}

/**
 * Once a minute, one line per title that was up: the wearer and the players
 * the game sent it to since the last line (#945), then the counts start over.
 */
static void Overhead_LogSent()
{
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		if (Overhead_Entity(owner) <= MaxClients || !IsClientInGame(owner))
		{
			continue;
		}
		int sent = 0;
		bool self = false;
		for (int v = 1; v <= MaxClients; v++)
		{
			if (g_bOverheadSent[owner][v])
			{
				g_bOverheadSent[owner][v] = false;
				if (v == owner)
				{
					self = true;
				}
				else
				{
					sent++;
				}
			}
		}
		char shimmer[128];
		shimmer[0] = '\0';
		int stops[TITAN_GRADIENT_STOPS_MAX], count;
		float period;
		int mode = Overhead_Gradient(owner, stops, count, period);
		int letters = OverheadLetters_Count(owner);
		if (mode != TITAN_GRADIENT_NONE && letters > 0)
		{
			FormatEx(shimmer, sizeof(shimmer), ", shimmering letter by letter (%d letters) left to right through a %d-colour gradient every %.1f s", letters, count, period);
		}
		else if (mode != TITAN_GRADIENT_NONE)
		{
			FormatEx(shimmer, sizeof(shimmer), ", %s through a %d-colour gradient every %.1f s",
				mode == TITAN_GRADIENT_PULSE ? "pulsing" : "shimmering", count, period);
		}
		LogMessage("Titles: \"%s\" above %N was drawn for %d other players in the last minute%s%s",
			g_sOverheadText[owner], owner, sent, self ? " and for the wearer in third person" : "", shimmer);
	}
}

/** `viewer` spectates `owner` in first person (the title would sit in their view). */
static bool Overhead_InEyes(int viewer, int owner)
{
	return !IsPlayerAlive(viewer)
		&& GetEntProp(viewer, Prop_Send, "m_iObserverMode") == OBS_MODE_IN_EYE
		&& GetEntPropEnt(viewer, Prop_Send, "m_hObserverTarget") == owner;
}

public Action Overhead_Transmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	if (viewer < 1 || viewer > MaxClients || entity >= TITAN_ENTITY_SLOTS)
	{
		return Plugin_Handled;
	}
	int owner = g_iOverheadOwner[entity];
	if (owner < 1 || !g_bOverheadShown[owner] || !g_bOverheadNear[owner][viewer])
	{
		return Plugin_Handled;
	}
	g_bOverheadSent[owner][viewer] = true;
	return Plugin_Continue;
}

/** Plugin unload or reload: no title left behind without its hook. */
void Overhead_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Overhead_Remove(client);
	}
}
