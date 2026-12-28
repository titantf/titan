// titan-seasonal: Christmas Day (titantf/titan#1611). All the time it is 25
// December somewhere (24 Dec 10:00 UTC to 26 Dec 12:00 UTC, every year,
// christmas_pure.sp) "Merry Christmas" stands in the sky over the middle of the
// play area, each letter in its own colour, red to green, the colours moving
// slowly from left to right. A player who joins a team gets one chat line per map.
//
// The words are one point_worldtext per letter (stock TF2, nothing to
// download; a world text has one colour), all on the sky clock's spot (sky.sp)
// and turned to every viewer. Where the map has no room in the sky, smaller
// words hang over the objective nearest the middle; where that does not fit
// either, only the chat line stays.
//
// Driven by the clock, checked once a second, so a map change, a round restart
// or a plugin reload puts the words back. Nothing touches the round. They make
// way for the New Year sky clock, which uses the same spot. All the letters go
// up or none: never part of the words. Off with `titan_christmas 0`.
//
// `sm_christmas preview` (root) shows them now for XM_PREVIEW seconds,
// `sm_christmas stop` takes them down (on the day: until the next map),
// `sm_christmas info` tells the dates and the spot. Each change logs one
// "Christmas:" line.

#define XM_PREVIEW    600    // seconds a preview stays up
#define XM_RETRY      30     // seconds until the next try when the edicts are short
#define XM_LOW_FOOT   150.0  // the smaller words keep this far above the objective
#define XM_LOW_GAP    16.0   // and this far under the ceiling
#define XM_HALF_WIDTH (XM_WIDTH * 0.5) // half the words' width per text size

enum XMSpot
{
	XMSpot_Unknown,
	XMSpot_None,
	XMSpot_Sky,
	XMSpot_Objective
}

static ConVar s_cvChristmas;
static int s_iLetterRef[XM_LETTERS] = { INVALID_ENT_REFERENCE, ... };
static int s_iLetterColor[XM_LETTERS]; // the colour last sent, packed
static float s_flLetterCentre[XM_LETTERS];
static bool s_bWordsUp;
static bool s_bWordsStopped;    // `sm_christmas stop`: until the next map
static bool s_bWordsNoRoomTold;
static bool s_bWordsWaitTold;   // short of edicts: told once until the words are up
static int s_iPreviewUntil;     // 0 = no preview
static int s_iWordsRetryAt;
static XMSpot s_WordsSpot;
static float s_flWordsPos[3];
static float s_flWordsSize;
static bool s_bGreeted[MAXPLAYERS + 1];

/** The text sizes tried over an objective, biggest first (XM_LowTextSize caps them). */
static const float g_flXMLowSizes[] = { 96.0, 72.0, 48.0, 32.0 };

void Christmas_Init()
{
	s_cvChristmas = CreateConVar("titan_christmas", "1", "Merry Christmas in the sky while it is 25 December anywhere (1 = on)", _, true, 0.0, true, 1.0);
	RegAdminCmd("sm_christmas", Command_Christmas, ADMFLAG_CHEATS, "Merry Christmas in the sky: sm_christmas [preview | info | stop]");
	CreateTimer(1.0, Timer_Christmas, _, TIMER_REPEAT);
	char dates[96];
	Christmas_Dates(dates, sizeof(dates));
	LogMessage("Christmas: %s", dates);
}

void Christmas_OnMapStart()
{
	Christmas_Forget();
	s_WordsSpot = XMSpot_Unknown;
	s_bWordsStopped = false;
	s_bWordsNoRoomTold = false;
	s_bWordsWaitTold = false;
	s_iWordsRetryAt = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bGreeted[client] = false;
	}
}

/** Map end and plugin unload: no letter left behind. */
void Christmas_End()
{
	Christmas_Remove();
	s_iPreviewUntil = 0;
}

void Christmas_OnClientDisconnect(int client)
{
	s_bGreeted[client] = false;
}

/** "running from ... to ..." or "next from ... to ...". */
static void Christmas_Dates(char[] out, int maxlen)
{
	int now = GetTime();
	int start, end;
	XM_NextWindow(now, start, end);
	char from[32], to[32];
	NY_FormatUtc(start, from, sizeof(from));
	NY_FormatUtc(end, to, sizeof(to));
	Format(out, maxlen, "%s from %s to %s%s", now >= start ? "running" : "next", from, to,
		s_cvChristmas.BoolValue ? "" : " (off: titan_christmas is 0)");
}

public Action Timer_Christmas(Handle timer)
{
	Christmas_Check();
	return Plugin_Continue;
}

/** Puts the words up, moves their colours on or takes them down, as the clock and the preview say. */
static void Christmas_Check()
{
	int now = GetTime();
	bool day = s_cvChristmas.BoolValue && XM_Active(now);
	if (day)
	{
		Christmas_Greet();
	}
	bool preview = s_iPreviewUntil > now;
	if (!preview)
	{
		s_iPreviewUntil = 0;
	}
	if (!preview && (!day || s_bWordsStopped))
	{
		Christmas_TakeDown(s_bWordsStopped ? "stopped" : "over");
		return;
	}
	if (NewYear_ClockShown())
	{
		Christmas_TakeDown("the New Year clock is up");
		return;
	}
	if (s_bWordsUp && Christmas_Refresh(now))
	{
		return;
	}
	// First time on this map, or a round restart cleaned letters away.
	Christmas_Remove();
	if (now >= s_iWordsRetryAt && !Christmas_PutUp(now))
	{
		s_iWordsRetryAt = now + XM_RETRY;
	}
}

/** One line for each player who has joined a team, once per map. */
static void Christmas_Greet()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!s_bGreeted[client] && Seasonal_IsHuman(client) && GetClientTeam(client) > 0)
		{
			s_bGreeted[client] = true;
			Titan_PrintPlain(client, "\x07FF4040Merry \x0740DC50Christmas\x01 from titan.tf!");
		}
	}
}

/** The letters' new colours; false when one of them is gone. */
static bool Christmas_Refresh(int now)
{
	int letters[XM_LETTERS];
	for (int i = 0; i < XM_LETTERS; i++)
	{
		letters[i] = EntRefToEntIndex(s_iLetterRef[i]);
		if (letters[i] == INVALID_ENT_REFERENCE)
		{
			return false;
		}
	}
	for (int i = 0; i < XM_LETTERS; i++)
	{
		int color[4];
		int packed = Christmas_Color(now, i, color);
		if (packed != s_iLetterColor[i])
		{
			s_iLetterColor[i] = packed;
			Titan_SetWorldTextColor(letters[i], color);
		}
		// Sent to every player wherever they stand, not only to those whose view (PVS) holds it.
		SetEdictFlags(letters[i], GetEdictFlags(letters[i]) | FL_EDICT_ALWAYS);
	}
	return true;
}

static int Christmas_Color(int now, int letter, int color[4])
{
	int rgb[3];
	XM_LetterColor(now, s_flLetterCentre[letter], rgb);
	color[0] = rgb[0];
	color[1] = rgb[1];
	color[2] = rgb[2];
	color[3] = 255;
	return rgb[0] << 16 | rgb[1] << 8 | rgb[2];
}

/** Puts every letter up; false (and none up) when the map has no room for the words or the edicts are short. */
static bool Christmas_PutUp(int now)
{
	Christmas_FindSpot();
	char where[192];
	if (s_WordsSpot == XMSpot_None)
	{
		if (!s_bWordsNoRoomTold)
		{
			s_bWordsNoRoomTold = true;
			Christmas_Where(where, sizeof(where));
			LogMessage("Christmas: %s", where);
		}
		return false;
	}
	int before = Titan_GetEntityCount();
	if (!Titan_EntityRoom(TITAN_ENTITY_RESERVE + XM_LETTERS))
	{
		if (!s_bWordsWaitTold)
		{
			s_bWordsWaitTold = true;
			LogMessage("Christmas: waiting, too few free edicts (%d of %d used)", before, GetMaxEntities());
		}
		return false;
	}
	int count = 0;
	char message[128];
	for (int i = 0; i < strlen(XM_TEXT) && count < XM_LETTERS; i++)
	{
		float spacing, centre;
		if (!Titan_LetterLayout(XM_TEXT, i, message, sizeof(message), spacing, centre))
		{
			continue; // the space
		}
		s_flLetterCentre[count] = centre;
		int color[4];
		s_iLetterColor[count] = Christmas_Color(now, count, color);
		int letter = Titan_CreateWorldTextAt(s_flWordsPos, message, s_flWordsSize, color, TITAN_WORLDTEXT_FONT_BUILD,
			TITAN_WORLDTEXT_FACE_PLAYER, spacing, true);
		if (letter == 0)
		{
			break;
		}
		SetEdictFlags(letter, GetEdictFlags(letter) | FL_EDICT_ALWAYS);
		s_iLetterRef[count++] = EntIndexToEntRef(letter);
	}
	if (count < XM_LETTERS)
	{
		Christmas_Remove();
		LogMessage("Christmas: only %d of %d letters could be made, all taken down", count, XM_LETTERS);
		return false;
	}
	s_bWordsUp = true;
	s_bWordsWaitTold = false;
	Christmas_Where(where, sizeof(where));
	LogMessage("Christmas%s: up %s, %d letters, edicts %d to %d of %d", s_iPreviewUntil != 0 ? " (preview)" : "", where, count,
		before, Titan_GetEntityCount(), GetMaxEntities());
	return true;
}

/** Takes the words down with one log line; nothing when they are not up. */
static void Christmas_TakeDown(const char[] why)
{
	if (s_bWordsUp)
	{
		Christmas_Remove();
		LogMessage("Christmas: down (%s)", why);
	}
}

static void Christmas_Remove()
{
	for (int i = 0; i < XM_LETTERS; i++)
	{
		int letter = EntRefToEntIndex(s_iLetterRef[i]);
		if (letter != INVALID_ENT_REFERENCE)
		{
			RemoveEntity(letter);
		}
	}
	Christmas_Forget();
}

static void Christmas_Forget()
{
	for (int i = 0; i < XM_LETTERS; i++)
	{
		s_iLetterRef[i] = INVALID_ENT_REFERENCE;
	}
	s_bWordsUp = false;
}

/** Where the words go on this map, found once per map. */
static void Christmas_FindSpot()
{
	if (s_WordsSpot != XMSpot_Unknown)
	{
		return;
	}
	float size;
	if (Sky_ClockSpot(s_flWordsPos, size))
	{
		s_flWordsSize = XM_TextSize(Christmas_AreaExtent());
		s_WordsSpot = XMSpot_Sky;
		return;
	}
	s_WordsSpot = Christmas_ObjectiveSpot() ? XMSpot_Objective : XMSpot_None;
}

/** The longer side of the play area. */
static float Christmas_AreaExtent()
{
	float mins[3], maxs[3];
	Sky_PlayArea(mins, maxs);
	float x = maxs[0] - mins[0], y = maxs[1] - mins[1];
	return x > y ? x : y;
}

/** The spot over the control point (else the flag) nearest the middle of the play area, in the biggest size that fits. */
static bool Christmas_ObjectiveSpot()
{
	float mid[3], base[3];
	Sky_PlayAreaMiddle(mid);
	float best = -1.0;
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "team_control_point")) != -1)
	{
		Christmas_Nearer(entity, mid, best, base);
	}
	while (best < 0.0 && (entity = FindEntityByClassname(entity, "item_teamflag")) != -1)
	{
		Christmas_Nearer(entity, mid, best, base);
	}
	if (best < 0.0)
	{
		return false;
	}
	float ceiling[3];
	base[2] += 32.0;
	ceiling = base;
	ceiling[2] += 4096.0;
	TR_TraceRayFilter(base, ceiling, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Sky_TraceWorldOnly);
	if (TR_StartSolid())
	{
		return false;
	}
	TR_GetEndPosition(ceiling);
	float extent = Christmas_AreaExtent();
	for (int i = 0; i < sizeof(g_flXMLowSizes); i++)
	{
		float size = XM_LowTextSize(g_flXMLowSizes[i], extent);
		float pos[3];
		pos = base;
		pos[2] += XM_LOW_FOOT + size * 0.5;
		if (pos[2] + size * 0.5 + XM_LOW_GAP <= ceiling[2] && Christmas_ClearAround(pos, size * XM_HALF_WIDTH))
		{
			s_flWordsPos = pos;
			s_flWordsSize = size;
			return true;
		}
	}
	return false;
}

static void Christmas_Nearer(int entity, const float mid[3], float &best, float base[3])
{
	float origin[3];
	GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
	float distance = GetVectorDistance(origin, mid);
	if (best < 0.0 || distance < best)
	{
		best = distance;
		base = origin;
	}
}

/** No wall within `radius` of `pos` on any side: the words turn to every viewer. */
static bool Christmas_ClearAround(const float pos[3], float radius)
{
	for (int i = 0; i < 8; i++)
	{
		float end[3];
		float angle = float(i) * FLOAT_PI * 0.25;
		end[0] = pos[0] + Cosine(angle) * radius;
		end[1] = pos[1] + Sine(angle) * radius;
		end[2] = pos[2];
		TR_TraceRayFilter(pos, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Sky_TraceWorldOnly);
		if (TR_StartSolid() || TR_DidHit())
		{
			return false;
		}
	}
	return true;
}

/** Where the words go, for the log and `sm_christmas info`. */
static void Christmas_Where(char[] out, int maxlen)
{
	Christmas_FindSpot();
	if (s_WordsSpot == XMSpot_None)
	{
		strcopy(out, maxlen, "no room for the words on this map (low or no sky, nothing clear over an objective): chat line only");
		return;
	}
	Format(out, maxlen, "%s at %.0f %.0f %.0f, text size %.0f", s_WordsSpot == XMSpot_Sky ? "in the sky" : "over the middle objective",
		s_flWordsPos[0], s_flWordsPos[1], s_flWordsPos[2], s_flWordsSize);
}

public Action Command_Christmas(int client, int args)
{
	char sub[16];
	GetCmdArg(1, sub, sizeof(sub));
	char text[192];
	if (StrEqual(sub, "preview", false))
	{
		s_iPreviewUntil = GetTime() + XM_PREVIEW;
		s_iWordsRetryAt = 0;
		LogAction(client, -1, "\"%L\" started the Christmas preview for %d s", client, XM_PREVIEW);
		Christmas_Check(); // now, not with the timer: an empty server sleeps
		Christmas_Where(text, sizeof(text));
		Seasonal_Reply(client, "Christmas preview for %d minutes, %s: %s (sm_christmas stop ends it).", XM_PREVIEW / 60,
			s_bWordsUp ? "up" : "not up", text);
		return Plugin_Handled;
	}
	if (StrEqual(sub, "stop", false))
	{
		bool day = s_cvChristmas.BoolValue && XM_Active(GetTime());
		s_iPreviewUntil = 0;
		s_bWordsStopped = true;
		LogAction(client, -1, "\"%L\" stopped the Christmas words", client);
		Christmas_TakeDown("stopped");
		Seasonal_Reply(client, day ? "The words are down until the next map (titan_christmas 0 keeps them off)." : "The preview is over.");
		return Plugin_Handled;
	}
	if (args > 0 && !StrEqual(sub, "info", false))
	{
		Seasonal_Reply(client, "Usage: sm_christmas [preview | info | stop]");
		return Plugin_Handled;
	}
	Christmas_Dates(text, sizeof(text));
	Seasonal_Reply(client, "Christmas: %s. The words are %s.", text, s_bWordsUp ? "up" : "not up");
	Christmas_Where(text, sizeof(text));
	Seasonal_Reply(client, "This map: %s.", text);
	return Plugin_Handled;
}
