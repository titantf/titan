// titan-autoplay: where the bot looks, and the player's own screen with it (#6999).
//
// The view of a command turns the player for everybody else, but never for the player: their game keeps its own view.
// Look_Send puts the bot's view on their screen too. TF2 sends it with the next snapshot, about 7 bytes, and their game
// answers with it in its next commands, so a player who takes over goes on from there without a jump. It moves no mouse:
// the counts of the mouse, which give control back, come from the mouse only.
//
// Without an enemy the bot looks some way ahead along its route, so up or down stairs and into a corner, and now and then
// to where somebody can come from: the place where it lost an enemy, then the paths that lead out of sight (TA_Look).

#define LOOK_TURN 9.0         // most degrees of turn per tick in a fight
#define LOOK_TURN_CALM 3.5    // the same while it looks around
#define LOOK_TILT 40.0        // looks up or down at most this much on its way
#define LOOK_SIDE 85.0        // glances at most this far from its way: TF2 slows who walks backwards
#define LOOK_SIDE_SLENDER 60.0 // in the dark, with a flashlight
#define LOOK_SPOTS 6          // paths out of sight that it keeps
#define LOOK_LOST 6.0         // seconds that it still looks where an enemy went
#define LOOK_TELL 10.0        // seconds of play after which the log says what the player's own view did

enum struct View
{
	float speed[2];     // degrees it turned in the last tick
	float quick;        // 0.8 to 1.2, another one for each look: nobody turns the same way twice
	bool glance;        // looks at `at`, else along its way
	float at[3];
	float until;        // and does that until then
	bool lost;          // the last glance was for an enemy out of sight
	int spot;           // the last path it looked at
	int spots;
	float askAt;        // no new paths before this time
	float askFrom[3];
	float range;        // how far along the route it sees now, 0 = not at all
	float rangeAt;
	// What the player's own game says, for the log.
	float own[3];
	float ownTurned;
	float turned;
	float since;
	float apart;        // degrees between the two views, added up
	float apartMost;
	int ticks;
	bool told;
}

static View s_View[MAXPLAYERS + 1];
static float s_vSpot[MAXPLAYERS + 1][LOOK_SPOTS][3];
static Profiler s_hSend;

// Trial numbers.
static float s_flTurned;
static int s_iGlances[3]; // at a lost enemy, at a path, just around
static int s_iAsks;
static int s_iFound;
static float s_flAskMs;
static float s_flAskMost;
static int s_iSends;
static float s_flSendMs;
static float s_flSendMost;

/** A new life, or another one plays: nothing of the old place counts. */
void Look_Reset(int client)
{
	s_View[client].speed[0] = 0.0;
	s_View[client].speed[1] = 0.0;
	s_View[client].quick = 1.0;
	s_View[client].glance = false;
	s_View[client].until = GetGameTime() + 1.0;
	s_View[client].lost = false;
	s_View[client].spot = -1;
	s_View[client].spots = 0;
	s_View[client].askAt = 0.0;
	s_View[client].range = 0.0;
	s_View[client].rangeAt = 0.0;
}

/** `a` minus `b` in degrees, -180 to 180. */
static float Look_Diff(float a, float b)
{
	float diff = a - b;
	while (diff > 180.0)
	{
		diff -= 360.0;
	}
	while (diff < -180.0)
	{
		diff += 360.0;
	}
	return diff;
}

static float Look_Clamp(float value, float most)
{
	return value > most ? most : (value < -most ? -most : value);
}

/** The angles from the eye to a place; they stay as they are for one right above or below. */
static void Look_At(const float eye[3], const float at[3], float want[3])
{
	float to[3];
	MakeVectorFromPoints(eye, at, to);
	if (to[0] * to[0] + to[1] * to[1] < 24.0 * 24.0)
	{
		return;
	}
	GetVectorAngles(to, want);
	want[0] = Look_Clamp(Look_Diff(want[0], 0.0), LOOK_TILT);
}

/**
 * Turns part of the way to `want`; returns how many degrees are left. A turn begins slowly and ends slowly, and is never
 * longer than what is left, so the view does not swing past it.
 */
float Look_Turn(int client, const float want[3], bool fast)
{
	float quick = s_View[client].quick, left;
	float share = (fast ? 0.3 : 0.1) * quick, most = (fast ? LOOK_TURN : LOOK_TURN_CALM) * quick, grow = fast ? 1.5 : 0.35;
	for (int k = 0; k < 2; k++)
	{
		float diff = Look_Diff(want[k], g_Walk[client].aim[k]);
		float step = Look_Clamp(diff * share, most), was = s_View[client].speed[k];
		step = Look_Clamp(step, (was * step > 0.0 ? FloatAbs(was) : 0.0) + grow);
		s_View[client].speed[k] = step;
		s_View[client].turned += FloatAbs(step);
		s_flTurned += FloatAbs(step);
		g_Walk[client].aim[k] = Look_Diff(g_Walk[client].aim[k] + step, 0.0);
		diff = FloatAbs(diff - step);
		left = diff > left ? diff : left;
	}
	g_Walk[client].aim[0] = Look_Clamp(g_Walk[client].aim[0], 89.0);
	return left;
}

public bool Look_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}

/** A place on the route ahead at the height of its eyes, as far along as it can see. */
static bool Look_Ahead(int client, const float origin[3], const float eye[3], float now, float at[3])
{
	float high = eye[2] - origin[2];
	if (now >= s_View[client].rangeAt)
	{
		s_View[client].rangeAt = now + 0.25;
		s_View[client].range = 0.0;
		for (float range = 450.0; range > 100.0 && Nav_Ahead(client, origin, range, at); range -= 160.0)
		{
			at[2] += high;
			TR_TraceRayFilter(eye, at, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Look_NoPlayers);
			if (!TR_DidHit())
			{
				s_View[client].range = range;
				break;
			}
		}
	}
	if (s_View[client].range <= 0.0 || !Nav_Ahead(client, origin, s_View[client].range, at))
	{
		return false;
	}
	at[2] += high;
	return true;
}

/** Asks for the paths that lead out of sight from here, every few seconds or some way on. */
static void Look_Ask(int client, const float origin[3], float now)
{
	if (now < s_View[client].askAt && (s_View[client].spots == 0 || GetVectorDistance(origin, s_View[client].askFrom) < 250.0))
	{
		return;
	}
	char cmd[64], reply[192];
	FormatEx(cmd, sizeof(cmd), "TA_Look(%.1f, %.1f, %.1f)", origin[0], origin[1], origin[2]);
	float ms;
	if (!Nav_Question(cmd, reply, sizeof(reply), ms))
	{
		s_View[client].askAt = now + 0.1; // the turn of a route, or no nav mesh
		s_View[client].spots = 0;
		return;
	}
	s_iAsks++;
	s_flAskMs += ms;
	s_flAskMost = ms > s_flAskMost ? ms : s_flAskMost;
	s_View[client].askAt = now + 2.5 + GetURandomFloat();
	s_View[client].askFrom = origin;
	s_View[client].spot = -1;
	int at = 4, count, value, n;
	at += StringToIntEx(reply[at], count);
	for (; n < count && n < LOOK_SPOTS; n++)
	{
		for (int k = 0; k < 3; k++)
		{
			at += StringToIntEx(reply[at], value);
			s_vSpot[client][n][k] = float(value);
		}
	}
	s_View[client].spots = n;
	s_iFound += n;
}

/** Chooses what to glance at, at most `side` degrees from `yaw`. */
static bool Look_Pick(int client, const float eye[3], float yaw, float side, float now)
{
	float angles[3];
	bool lost = s_View[client].lost;
	s_View[client].lost = false;
	if (!lost && !g_Sight[client].visible && now - g_Sight[client].seenAt < LOOK_LOST)
	{
		angles[1] = yaw + 999.0;
		Look_At(eye, g_Sight[client].seenPos, angles);
		if (FloatAbs(Look_Diff(angles[1], yaw)) <= side)
		{
			s_View[client].at = g_Sight[client].seenPos;
			s_View[client].lost = true;
			s_iGlances[0]++;
			return true;
		}
	}
	int spots = s_View[client].spots, first = spots > 0 ? GetURandomInt() % spots : 0;
	for (int i = 0; i < spots; i++)
	{
		int spot = (first + i) % spots;
		if (spot == s_View[client].spot || GetVectorDistance(eye, s_vSpot[client][spot]) < 120.0)
		{
			continue;
		}
		Look_At(eye, s_vSpot[client][spot], angles);
		if (FloatAbs(Look_Diff(angles[1], yaw)) <= side)
		{
			s_View[client].at = s_vSpot[client][spot];
			s_View[client].spot = spot;
			s_iGlances[1]++;
			return true;
		}
	}
	// No path in reach: somewhere around, but not at a wall.
	float dir[3], at[3];
	angles[0] = 0.0;
	angles[1] = yaw + (GetURandomFloat() < 0.5 ? -1.0 : 1.0) * (25.0 + GetURandomFloat() * (side > 120.0 ? 95.0 : side - 25.0));
	angles[2] = 0.0;
	GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
	ScaleVector(dir, 400.0);
	AddVectors(eye, dir, at);
	TR_TraceRayFilter(eye, at, MASK_SOLID_BRUSHONLY, RayType_EndPoint, Look_NoPlayers);
	if (TR_DidHit())
	{
		return false;
	}
	s_View[client].at = at;
	s_iGlances[2]++;
	return true;
}

/** Nothing to aim at: the view along its way, with a glance now and then. True when it has to turn fast. */
bool Look_Around(int client, const float origin[3], const float eye[3], const float step[3], bool walking, int how, float want[3])
{
	float now = GetGameTime(), at[3];
	int enter = walking ? how & 15 : 0;
	want = g_Walk[client].aim;
	want[0] = 0.0;
	if (walking)
	{
		if (enter != 0 || !Look_Ahead(client, origin, eye, now, at))
		{
			at = step;
			at[2] += eye[2] - origin[2];
		}
		Look_At(eye, at, want);
		if (enter == NAV_HOW_LADDER_UP)
		{
			want[0] = -LOOK_TILT;
		}
	}
	GoalKind kind = g_Goal[client].kind;
	if (enter != 0 || g_Walk[client].stuck > 0 || kind == Goal_Flee || kind == Goal_Exit)
	{
		s_View[client].glance = false;
		s_View[client].until = now + 0.5;
		return true; // eyes on the way: a jump, a ladder, or something behind it
	}
	Look_Ask(client, origin, now);
	if (now >= s_View[client].until)
	{
		float side = !walking ? 180.0 : (g_ModeOwn == ModeOwn_Slender ? LOOK_SIDE_SLENDER : LOOK_SIDE);
		s_View[client].glance = (!walking || !s_View[client].glance) && Look_Pick(client, eye, want[1], side, now);
		s_View[client].quick = 0.8 + GetURandomFloat() * 0.4;
		s_View[client].until = now + (!walking ? 0.9 + GetURandomFloat() * 1.3
			: (s_View[client].glance ? 0.6 + GetURandomFloat() * 0.6 : 0.7 + GetURandomFloat() * 1.3));
	}
	if (s_View[client].glance)
	{
		Look_At(eye, s_View[client].at, want);
	}
	return false;
}

/** Degrees between the view of the bot and the one the player's own game has. */
static float Look_Apart(int client)
{
	float yaw = FloatAbs(Look_Diff(g_Walk[client].aim[1], s_View[client].own[1]));
	float pitch = FloatAbs(Look_Diff(g_Walk[client].aim[0], s_View[client].own[0]));
	return yaw > pitch ? yaw : pitch;
}

/**
 * Turns the player's own screen to the view of the bot, once a tick while the two differ. TF2's own bots have no screen;
 * the measuring run sends it to its bots too, for the time it takes.
 */
void Look_Send(int client)
{
	bool fake = IsFakeClient(client);
	if (fake ? !Trial_Drives(client) : Look_Apart(client) < 0.1)
	{
		return;
	}
	float angles[3];
	angles[0] = g_Walk[client].aim[0];
	angles[1] = g_Walk[client].aim[1];
	if (!fake)
	{
		TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
		return;
	}
	if (s_hSend == null)
	{
		s_hSend = new Profiler();
	}
	s_hSend.Start();
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
	s_hSend.Stop();
	float ms = s_hSend.Time * 1000.0;
	s_iSends++;
	s_flSendMs += ms;
	s_flSendMost = ms > s_flSendMost ? ms : s_flSendMost;
}

/** The bot takes over: the log counts from here. */
void Look_Begin(int client)
{
	GetClientEyeAngles(client, s_View[client].own);
	s_View[client].ownTurned = 0.0;
	s_View[client].turned = 0.0;
	s_View[client].since = GetGameTime();
	s_View[client].apart = 0.0;
	s_View[client].apartMost = 0.0;
	s_View[client].ticks = 0;
	s_View[client].told = false;
}

/** The view in a command as it came from the player's game, while the bot plays. */
void Look_Own(int client, const float angles[3])
{
	float before[3];
	before = s_View[client].own;
	s_View[client].own = angles;
	if (!IsPlayerAlive(client))
	{
		return; // looks at others
	}
	s_View[client].ownTurned += FloatAbs(Look_Diff(angles[0], before[0])) + FloatAbs(Look_Diff(angles[1], before[1]));
	float apart = Look_Apart(client);
	s_View[client].apart += apart;
	s_View[client].apartMost = apart > s_View[client].apartMost ? apart : s_View[client].apartMost;
	s_View[client].ticks++;
	if (!s_View[client].told && GetGameTime() - s_View[client].since >= LOOK_TELL)
	{
		s_View[client].told = true;
		Look_Log(client, "while it plays");
	}
}

/** Does the player's own view follow the bot's? */
void Look_Log(int client, const char[] when)
{
	int ticks = s_View[client].ticks;
	LogMessage("autoplay view %L %s: bot %.0f %.0f, own view %.0f %.0f, %.1f apart; in %.0fs the bot turned %.0f degrees and the own view %.0f, %.1f apart on average, %.1f at most", client, when,
		g_Walk[client].aim[0], g_Walk[client].aim[1], s_View[client].own[0], s_View[client].own[1], Look_Apart(client),
		GetGameTime() - s_View[client].since, s_View[client].turned, s_View[client].ownTurned,
		ticks > 0 ? s_View[client].apart / float(ticks) : 0.0, s_View[client].apartMost);
}

/** For the measuring run: what the looking around did and cost. The next run counts from zero. */
void Look_Report()
{
	LogMessage("trial view: turned %.0f degrees | glances at a lost enemy %d, at a path %d, around %d | asks for paths %d, %d found, avg %.3fms, longest %.2fms | views sent %d, avg %.4fms, longest %.3fms", s_flTurned,
		s_iGlances[0], s_iGlances[1], s_iGlances[2], s_iAsks, s_iFound, s_iAsks > 0 ? s_flAskMs / float(s_iAsks) : 0.0,
		s_flAskMost, s_iSends, s_iSends > 0 ? s_flSendMs / float(s_iSends) : 0.0, s_flSendMost);
	s_flTurned = 0.0;
	s_iGlances[0] = 0;
	s_iGlances[1] = 0;
	s_iGlances[2] = 0;
	s_iAsks = 0;
	s_iFound = 0;
	s_flAskMs = 0.0;
	s_flAskMost = 0.0;
	s_iSends = 0;
	s_flSendMs = 0.0;
	s_flSendMost = 0.0;
}
