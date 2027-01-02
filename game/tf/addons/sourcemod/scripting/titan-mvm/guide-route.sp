// titan-mvm: the way to the goal of the Machine Attacks guide (guide.sp, #1603), from TF2's own nav
// mesh, for each player from where they stand: how far it is, the next door, stairs or ladder on it
// (with a marker of its own), and a trail with arrows on the ground. It is worked out again every few
// seconds, one player at a time, while the help is on the screen. Like titan-autoplay/nav.sp, a
// hidden logic_script (guide-way.sp) asks the nav mesh, and the answer comes back in an event nobody else sees.
// Without a walking way (a lift, a teleporter, no nav mesh) an arrow points straight at the goal.

#include "guide-way.sp"

#define GUIDE_ANNOTATION_WAY 88436 // the second marker, at the next door or stairs
#define GUIDE_WAY_POINTS 33      // the player and the next 32 points
#define GUIDE_WAY_TICK 0.1       // seconds between the ways of two players
#define GUIDE_WAY_WAIT 3.0       // seconds between two ways of one player
#define GUIDE_WAY_NEAR 400.0     // a goal this near with nothing in between needs no second marker
#define GUIDE_WAY_AHEAD 600.0    // the second marker on a way without a door or stairs
#define GUIDE_WAY_START 100.0    // a door or stairs nearer than this is being used already
#define GUIDE_DOOR_SIDE 110.0    // a door this near to the way is on it
#define GUIDE_DOOR_HEIGHT 200.0
#define GUIDE_DOORS 96
#define GUIDE_TRAIL_LENGTH 1500.0
#define GUIDE_TRAIL_BEAMS 26     // a client takes 32 temporary effects at once
#define GUIDE_TRAIL_ARROW 220.0  // units between two arrow heads
#define GUIDE_TRAIL_HEIGHT 14.0

static int s_iWayScript = INVALID_ENT_REFERENCE;
static char s_sWayEvent[32];     // the event answers come back in
static char s_sWayReply[1200];
static int s_iWaySprite;
static Handle s_hWayTimer;
static int s_iWayTurn;           // the player looked at last

static float s_vWay[GUIDE_WAY_POINTS][3];  // the way worked out last, from the player on
static int s_iWayHow[GUIDE_WAY_POINTS];
static int s_iWayCount;
static int s_iWayLength;         // units, all of it
static bool s_bWayShut;          // it leads through something that is closed now

static bool s_bWayText[MAXPLAYERS + 1];    // say it in chat with the next way
static bool s_bWayTrail[MAXPLAYERS + 1];
static bool s_bWayLog[MAXPLAYERS + 1];
static bool s_bWayMarked[MAXPLAYERS + 1];
static float s_vWayMark[MAXPLAYERS + 1][3]; // the second marker, drawn again when it moves
static float s_fWayEnd[MAXPLAYERS + 1];
static float s_fWayNext[MAXPLAYERS + 1];

void Guide_RouteInit()
{
	static const char events[][] = { "hltv_message", "hltv_chat" };
	for (int i = 0; i < sizeof(events); i++)
	{
		if (HookEventEx(events[i], Guide_OnWayReply, EventHookMode_Pre))
		{
			strcopy(s_sWayEvent, sizeof(s_sWayEvent), events[i]);
			return;
		}
	}
	LogError("titan-mvm: no game event to answer the guide's ways with");
}

void Guide_RouteMapStart()
{
	s_iWayScript = INVALID_ENT_REFERENCE;
	s_iWaySprite = PrecacheModel("materials/sprites/laserbeam.vmt");
}

void Guide_RouteCleanup()
{
	int entity = EntRefToEntIndex(s_iWayScript);
	if (entity > MaxClients)
	{
		RemoveEntity(entity);
	}
	s_iWayScript = INVALID_ENT_REFERENCE;
}

/** Our own answers: read here and never sent on. */
public Action Guide_OnWayReply(Event event, const char[] name, bool dontBroadcast)
{
	char head[5];
	event.GetString("text", head, sizeof(head));
	if (!StrEqual(head, "tgw "))
	{
		return Plugin_Continue;
	}
	event.GetString("text", s_sWayReply, sizeof(s_sWayReply));
	return Plugin_Handled;
}

/** Show this player the way for `seconds`: the next door or stairs, and the trail with `trail`.
 *  `text` also says it in chat once, `log` writes the first way to the server log. */
void Guide_RouteAsk(int client, float seconds, bool trail, bool text, bool log)
{
	s_fWayEnd[client] = GetGameTime() + seconds;
	s_vWayMark[client][2] = 99999.0; // draw it again, for the new time
	s_fWayNext[client] = 0.0;
	s_bWayTrail[client] = trail;
	s_bWayText[client] = text;
	s_bWayLog[client] = log;
	if (s_hWayTimer == null)
	{
		s_hWayTimer = CreateTimer(GUIDE_WAY_TICK, Timer_GuideWay, _, TIMER_REPEAT);
	}
}

void Guide_RouteStop(int client, bool here)
{
	if (here && s_bWayMarked[client])
	{
		Guide_Hide(client, GUIDE_ANNOTATION_WAY);
	}
	s_bWayMarked[client] = false;
	s_fWayEnd[client] = 0.0;
}

public Action Timer_GuideWay(Handle timer)
{
	float now = GetGameTime();
	bool any = false;
	for (int i = 0; i < MaxClients; i++)
	{
		int client = (s_iWayTurn + i) % MaxClients + 1;
		if (s_fWayEnd[client] <= now || s_fWayEnd[client] > now + 600.0 || !Mvm_IsHuman(client))
		{
			s_fWayEnd[client] = 0.0;
			continue;
		}
		any = true;
		if (s_fWayNext[client] > now || !IsPlayerAlive(client))
		{
			continue;
		}
		s_iWayTurn = client; // the player after this one is next
		s_fWayNext[client] = now + GUIDE_WAY_WAIT;
		Guide_RouteGive(client);
		break;
	}
	if (any)
	{
		return Plugin_Continue;
	}
	s_hWayTimer = null;
	return Plugin_Stop;
}

static void Guide_RouteGive(int client)
{
	float from[3], goal[3], next[3];
	GetClientAbsOrigin(client, from);
	if (Guide_LiveCount() > 0 || Guide_Nearest(from, goal) < 0.0)
	{
		// The robots of this step are what to do now, no door or stairs (#7009), or they are not out yet.
		if (s_bWayMarked[client])
		{
			Guide_Hide(client, GUIDE_ANNOTATION_WAY);
			s_bWayMarked[client] = false;
		}
		return;
	}
	bool walk = Guide_RouteBuild(from, goal, GetClientTeam(client));
	GuideTurn turn = GuideTurn_None;
	bool second = walk && Guide_RoutePick(next, turn);
	if (second)
	{
		static const char marks[][] = { "This way first", "Go through this door", "Go up here", "Go down here", "Use this ladder" };
		if (!s_bWayMarked[client] || GetVectorDistance(next, s_vWayMark[client]) > 32.0)
		{
			Guide_Annotate(client, GUIDE_ANNOTATION_WAY, next, marks[turn], s_fWayEnd[client] - GetGameTime());
			s_bWayMarked[client] = true;
			s_vWayMark[client] = next;
		}
	}
	else if (s_bWayMarked[client])
	{
		Guide_Hide(client, GUIDE_ANNOTATION_WAY);
		s_bWayMarked[client] = false;
	}
	if (!walk && s_bWayText[client])
	{
		s_bWayTrail[client] = true; // the text below says an arrow points at the goal
	}
	if (s_bWayTrail[client])
	{
		if (walk)
		{
			Guide_TrailDraw(client);
		}
		else
		{
			Guide_TrailStraight(client, goal);
		}
	}
	if (s_bWayText[client])
	{
		s_bWayText[client] = false;
		Guide_RouteText(client, walk, second, turn);
	}
	if (s_bWayLog[client])
	{
		s_bWayLog[client] = false;
		char what[64];
		FormatEx(what, sizeof(what), "%d units, %d points%s", s_iWayLength, s_iWayCount, s_bWayShut ? ", a part is closed" : "");
		LogMessage("titan-mvm: guide way: map %s, from %.0f %.0f %.0f to %.0f %.0f %.0f, %s", g_sGuideMap,
			from[0], from[1], from[2], goal[0], goal[1], goal[2], walk ? what : "no walking way, straight arrow");
	}
}

static void Guide_RouteText(int client, bool walk, bool second, GuideTurn turn)
{
	if (!walk)
	{
		Titan_PrintToChat(client, "Hint: I don't know the way from here. The arrow points straight at the goal. A door, a lift or a teleporter can come first.");
		return;
	}
	static const char first[][] = {
		"Go to the second marker first.",
		"Go through the marked door first.",
		"Go up at the second marker first.",
		"Go down at the second marker first.",
		"Use the marked ladder first."
	};
	int meters = RoundToCeil(float(s_iWayLength) / 52.5); // 16 units are a foot
	Titan_PrintToChat(client, "Hint: The way is about %d m. %s%s", meters, second ? first[turn] : "Nothing is in between.",
		s_bWayShut ? " A part of it is still closed." : "");
}

static int Guide_WayScript()
{
	int entity = EntRefToEntIndex(s_iWayScript);
	if (entity > MaxClients)
	{
		return entity;
	}
	if (s_sWayEvent[0] == '\0' || !Titan_CanSpawnEntity())
	{
		return -1;
	}
	entity = CreateEntityByName("logic_script");
	if (!Titan_IsValidServerEnt(entity))
	{
		return -1;
	}
	DispatchKeyValue(entity, "targetname", "titan_guide");
	DispatchSpawn(entity);
	char set[64];
	FormatEx(set, sizeof(set), "tgEvent <- \"%s\"", s_sWayEvent);
	SetVariantString(set);
	AcceptEntityInput(entity, "RunScriptCode");
	SetVariantString(GUIDE_WAY_SCRIPT);
	AcceptEntityInput(entity, "RunScriptCode");
	s_iWayScript = EntIndexToEntRef(entity);
	return entity;
}

/** The way from `from` to `goal` into s_vWay. False without one. */
static bool Guide_RouteBuild(const float from[3], const float goal[3], int team)
{
	s_iWayCount = 0;
	s_iWayLength = 0;
	s_bWayShut = false;
	int entity = Guide_WayScript();
	if (entity == -1)
	{
		return false;
	}
	char cmd[192];
	FormatEx(cmd, sizeof(cmd), "TG_Path(%.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %d, %d)",
		from[0], from[1], from[2], goal[0], goal[1], goal[2], team, GUIDE_WAY_POINTS - 1);
	s_sWayReply[0] = '\0';
	SetVariantString(cmd);
	AcceptEntityInput(entity, "RunScriptCode"); // runs in this frame
	if (s_sWayReply[0] == '\0')
	{
		return false;
	}
	int at = 4, count, shut;
	at += StringToIntEx(s_sWayReply[at], count);
	at += StringToIntEx(s_sWayReply[at], s_iWayLength);
	at += StringToIntEx(s_sWayReply[at], shut);
	if (count < 1)
	{
		return false;
	}
	s_bWayShut = shut != 0;
	s_vWay[0] = from;
	s_iWayHow[0] = 0;
	s_iWayCount = 1;
	for (int i = 0; i < count && s_iWayCount < GUIDE_WAY_POINTS; i++)
	{
		int value[4];
		for (int k = 0; k < 4; k++)
		{
			int used = StringToIntEx(s_sWayReply[at], value[k]);
			if (used < 1)
			{
				return s_iWayCount > 1;
			}
			at += used;
		}
		for (int k = 0; k < 3; k++)
		{
			s_vWay[s_iWayCount][k] = float(value[k]);
		}
		s_iWayHow[s_iWayCount] = value[3];
		s_iWayCount++;
	}
	return true;
}

/** The next door, stairs or ladder on the way, else a point ahead. False when the goal is near. */
static bool Guide_RoutePick(float next[3], GuideTurn &turn)
{
	static float doors[GUIDE_DOORS][3];
	int count = Guide_Doors(doors);
	float walked = 0.0;
	int ahead = 0, end;
	for (int i = 0; i + 1 < s_iWayCount; i++)
	{
		float piece = GetVectorDistance(s_vWay[i], s_vWay[i + 1]);
		for (int d = 0; d < count; d++)
		{
			if (walked + GetVectorDistance(s_vWay[i], doors[d]) < GUIDE_WAY_START
				|| FloatAbs(doors[d][2] - s_vWay[i + 1][2]) > GUIDE_DOOR_HEIGHT
				|| Guide_LineDistance(s_vWay[i], s_vWay[i + 1], doors[d]) > GUIDE_DOOR_SIDE)
			{
				continue;
			}
			turn = GuideTurn_Door;
			next = doors[d];
			return true;
		}
		turn = Guide_Climb(s_vWay, s_iWayHow, s_iWayCount, i, end);
		if (turn != GuideTurn_None)
		{
			next = s_vWay[walked < GUIDE_WAY_START ? end : i]; // on the stairs already: their end
			return true;
		}
		walked += piece;
		if (ahead == 0 && walked >= GUIDE_WAY_AHEAD)
		{
			ahead = i + 1;
		}
	}
	turn = GuideTurn_None;
	if (float(s_iWayLength) < GUIDE_WAY_NEAR || s_iWayCount < 3)
	{
		return false;
	}
	next = s_vWay[ahead > 0 ? ahead : s_iWayCount / 2];
	return true;
}

/** The middle of every door on the map. */
static int Guide_Doors(float doors[GUIDE_DOORS][3])
{
	static const char classes[][] = { "func_door", "func_door_rotating", "prop_door_rotating" };
	int count = 0;
	float low[3], high[3];
	for (int c = 0; c < sizeof(classes); c++)
	{
		int entity = -1;
		while (count < GUIDE_DOORS && (entity = FindEntityByClassname(entity, classes[c])) != -1)
		{
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", doors[count]);
			GetEntPropVector(entity, Prop_Send, "m_vecMins", low);
			GetEntPropVector(entity, Prop_Send, "m_vecMaxs", high);
			for (int k = 0; k < 3; k++)
			{
				doors[count][k] += (low[k] + high[k]) / 2.0;
			}
			count++;
		}
	}
	return count;
}

static void Guide_TrailDraw(int client)
{
	float a[3], b[3], length = 0.0, arrow = 0.0;
	int beams = 0;
	a = s_vWay[0];
	a[2] += GUIDE_TRAIL_HEIGHT;
	for (int i = 1; i < s_iWayCount && length < GUIDE_TRAIL_LENGTH && beams + 3 <= GUIDE_TRAIL_BEAMS; i++)
	{
		b = s_vWay[i];
		b[2] += GUIDE_TRAIL_HEIGHT;
		float piece = GetVectorDistance(a, b);
		if (piece < 48.0 && i + 1 < s_iWayCount)
		{
			continue; // too short to see
		}
		length += piece;
		arrow += piece;
		Guide_Beam(client, a, b);
		beams++;
		if (arrow >= GUIDE_TRAIL_ARROW || i + 1 == s_iWayCount)
		{
			arrow = 0.0;
			Guide_ArrowHead(client, a, b);
			beams += 2;
		}
		a = b;
	}
}

/** No way to walk: an arrow in front of the player, straight at the goal. */
static void Guide_TrailStraight(int client, const float goal[3])
{
	float eyes[3], a[3], b[3], way[3];
	GetClientEyePosition(client, eyes);
	eyes[2] -= 20.0;
	MakeVectorFromPoints(eyes, goal, way);
	float length = NormalizeVector(way, way);
	float reach = length < 260.0 ? length : 260.0;
	for (int k = 0; k < 3; k++)
	{
		a[k] = eyes[k] + way[k] * 60.0;
		b[k] = eyes[k] + way[k] * reach;
	}
	if (reach > 80.0)
	{
		Guide_Beam(client, a, b);
		Guide_ArrowHead(client, a, b);
	}
}

static void Guide_ArrowHead(int client, const float a[3], const float b[3])
{
	float way[3], angles[3], side[3], back[3], p[3];
	MakeVectorFromPoints(a, b, way);
	GetVectorAngles(way, angles);
	GetAngleVectors(angles, way, side, NULL_VECTOR);
	for (int s = -1; s <= 1; s += 2)
	{
		for (int k = 0; k < 3; k++)
		{
			back[k] = way[k] * -34.0 + side[k] * 22.0 * float(s);
			p[k] = b[k] + back[k];
		}
		Guide_Beam(client, p, b);
	}
}

static void Guide_Beam(int client, const float a[3], const float b[3])
{
	static const int color[4] = { 255, 176, 48, 255 };
	TE_SetupBeamPoints(a, b, s_iWaySprite, 0, 0, 0, GUIDE_WAY_WAIT + 0.3, 5.0, 5.0, 0, 0.0, color, 0);
	TE_SendToClient(client);
}
