// titan-seasonal: the fireworks around the players (titantf/titan#1768), the
// second part of both shows next to the sky's (newyear_skybox.sp):
//   - sparks on every side of a player, 250 to 700 units away, at eye level
//     and a little over it, never on their crosshair; indoors too;
//   - fountains on the ground near them, each with a rocket at its end;
//   - on a map without a 3D skybox, and where a player sees none of it, big
//     balls 600 to 1,200 units over them: a burst with a ring of small ones
//     round it that widens and falls, a flash and a shock ring;
//   - a short light on the ground and walls around, NEAR_LIGHT_GAP apart.
// Near a player who hides (Near_Own: a Slender map, a prop in Prop Hunt, a cloaked
// Spy) the sparks and balls go to that player only, and no fountain starts: they
// would show the others where somebody hides (#2859, #3779).
// Every particle is booked in the players' budgets (newyear_fx.sp). Nothing
// here is an entity: they are all temp entities that end by themselves.

#define NEAR_FOUNTAINS     8       // at once, on the whole server
#define NEAR_ROCKET_ON     4       // ticks its rocket climbs then
#define NEAR_ROCKET_CLIMB  420.0
#define NEAR_EVERY         4       // ticks between two new ones
#define NEAR_SEE           1800.0
#define NEAR_BALLS         8       // balls that still have to widen
#define NEAR_BALL_WAIT     4       // ticks until they do
#define NEAR_LIGHT_GAP     0.5
#define NEAR_GLOW          "materials/sprites/glow01.vmt"
#define NEAR_RING          "materials/sprites/laserbeam.vmt"

static int s_iNearGlow;
static int s_iNearRing;
static int s_iNearTick;
static bool s_bNearOwn;                         // a Slender map: what is near a player is for them alone
static int s_iNearViewer;                       // whose turn it is to get a fountain
static int s_iNearAims[MAXPLAYERS + 1];
static int s_iBallAims[MAXPLAYERS + 1];
static float s_flNextLight[MAXPLAYERS + 1];

static int s_iFountainFor[NEAR_FOUNTAINS];      // the player it is near; 0 = none
static int s_iFountainTick[NEAR_FOUNTAINS];
static float s_flFountain[NEAR_FOUNTAINS][3];
static float s_flFountainTop[NEAR_FOUNTAINS];   // how high its rocket climbs

static int s_iBallWait[NEAR_BALLS];             // ticks left; 0 = none
static float s_flBall[NEAR_BALLS][3];
static int s_iBallOnly[NEAR_BALLS];             // the one player who sees it; 0 = everyone near

void Near_OnMapStart()
{
	s_iNearGlow = PrecacheModel(NEAR_GLOW);
	s_iNearRing = PrecacheModel(NEAR_RING);
	s_bNearOwn = Fog_MapKeeps();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_flNextLight[client] = 0.0;
	}
}

/** No fountain and no ball goes on: a show starts or ends, or the map does. */
void Near_Reset()
{
	for (int i = 0; i < NEAR_FOUNTAINS; i++)
	{
		s_iFountainFor[i] = 0;
	}
	for (int i = 0; i < NEAR_BALLS; i++)
	{
		s_iBallWait[i] = 0;
	}
}

/** What is near this player is for them alone: a Slender map, The Hidden (whose plugin is not ours, so for everyone), or a player who hides right now (titan/hidden.inc), a prop in Prop Hunt too. */
static bool Near_Own(int client)
{
	return s_bNearOwn || Titan_IsHidden(client) || Seasonal_ServerTypeContains("The Hidden");
}

/** Looks from `eye` along `dir` for `reach` units: how far a burst can go that way, off the wall. */
static float Near_Free(const float eye[3], const float dir[3], float reach)
{
	float end[3];
	Volley_Along(eye, dir, reach + VOLLEY_WALL, end);
	TR_TraceRayFilter(eye, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint, NYFx_TraceView);
	if (TR_StartSolid())
	{
		return 0.0;
	}
	if (!TR_DidHit())
	{
		return reach;
	}
	TR_GetEndPosition(end);
	return GetVectorDistance(eye, end) - VOLLEY_WALL;
}

/** A small burst near `client`, which everyone else with a view of it sees too, unless it is for `only` one player or this one hides (Near_Own). */
void Near_Aim(int client, int only = 0)
{
	float eye[3], look[3], best[3], pos[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, look);
	float most = 0.0;
	for (int attempt = 0; attempt < 5 && most < NY_NEAR_LOW; attempt++)
	{
		float up, aside, away, angles[3], dir[3];
		NY_NearAim(s_iNearAims[client]++, up, aside, away);
		angles[0] = -up + GetRandomFloat(-3.0, 3.0);
		angles[1] = look[1] + aside + GetRandomFloat(-6.0, 6.0);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		float reach = Near_Free(eye, dir, NY_NEAR_LOW + (NY_NEAR_FAR - NY_NEAR_LOW) * away);
		if (reach > most)
		{
			most = reach;
			best = dir;
		}
	}
	if (most < NY_NEAR_NEAREST)
	{
		NYFx_NoSpot();
		return;
	}
	Volley_Along(eye, best, most, pos);
	if (only == 0 && Near_Own(client))
	{
		int clients[MAXPLAYERS + 1];
		int count = NYFx_Seeing(pos, VOLLEY_SEE_BURST, client, true, clients);
		NYFx_BurstSounds(pos, false, clients, NYFx_Give(pos, NY_KIND_SPARK, clients, count, true));
		return;
	}
	NYFx_Burst(pos, NY_KIND_SPARK, VOLLEY_SEE_BURST, only);
}

/** A big ball over `client`; false when there is a roof in the way. */
bool Near_Ball(int client, int kind)
{
	float eye[3], look[3], dir[3], pos[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, look);
	float reach = 0.0;
	for (int attempt = 0; attempt < 4 && reach < NY_BALL_NEAREST; attempt++)
	{
		float up, aside, height, angles[3];
		NY_BallAim(s_iBallAims[client]++, up, aside, height);
		angles[0] = -up;
		angles[1] = look[1] + aside + GetRandomFloat(-8.0, 8.0);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		reach = Near_Free(eye, dir, height / Sine(DegToRad(up)));
	}
	if (reach < NY_BALL_NEAREST)
	{
		return false;
	}
	Volley_Along(eye, dir, reach, pos);
	int clients[MAXPLAYERS + 1];
	int only = Near_Own(client) ? client : 0;
	int near = NYFx_Seeing(pos, VOLLEY_SEE_BURST, only, false, clients);
	int count = 0;
	for (int i = 0; i < near; i++)
	{
		if (!NYFx_BigAhead(clients[i]))
		{
			clients[count++] = clients[i];
		}
	}
	count = NYFx_Give(pos, kind, clients, count, true, true);
	if (count == 0)
	{
		return true; // no room in their budget now
	}
	Skybox_CountBall(clients[0]);
	Near_BallRing(pos, NY_BALL_RADIUS, clients, count);
	TE_SetupGlowSprite(pos, s_iNearGlow, 0.3, 1.5, 200);
	TE_Send(clients, count);
	int color[4] = { 255, 220, 150, 160 };
	TE_SetupBeamRingPoint(pos, 40.0, NY_BALL_RADIUS * 3.0, s_iNearRing, 0, 0, 0, 0.5, 14.0, 0.0, color, 0, 0);
	TE_Send(clients, count);
	for (int i = 0; i < count; i++)
	{
		g_iNYBigOwed[clients[i]] -= NY_BALL_COUNTS;
		Near_Light(pos, clients[i]);
	}
	NYFx_Boom(pos, clients, count);
	for (int i = 0; i < NEAR_BALLS; i++)
	{
		if (s_iBallWait[i] == 0)
		{
			s_iBallWait[i] = NEAR_BALL_WAIT;
			s_flBall[i] = pos;
			s_iBallOnly[i] = only;
			break;
		}
	}
	return true;
}

/** The small bursts on the outside of a ball. */
static void Near_BallRing(const float pos[3], float radius, const int[] clients, int count)
{
	float turn = GetRandomFloat(0.0, 90.0);
	for (int i = 0; i < NY_BALL_POINTS; i++)
	{
		float point[3];
		NY_BallPoint(i, pos, radius, turn, point);
		NYFx_Small(point, clients, count, NY_ROOM_BALL);
	}
}

/** An eighth of a second of the fountains and the balls; `more` false in the light part, when no new fountain starts. */
void Near_Tick(bool more)
{
	if (s_iNearTick++ % NEAR_EVERY == 0 && more && !s_bNearOwn)
	{
		Near_StartFountain();
	}
	for (int i = 0; i < NEAR_BALLS; i++)
	{
		if (s_iBallWait[i] > 0 && --s_iBallWait[i] == 0)
		{
			int clients[MAXPLAYERS + 1];
			float pos[3];
			pos = s_flBall[i];
			int count = NYFx_Seeing(pos, VOLLEY_SEE_BURST, s_iBallOnly[i], false, clients);
			pos[2] -= 60.0;
			Near_BallRing(pos, NY_BALL_RADIUS * 1.6, clients, count);
		}
	}
	for (int i = 0; i < NEAR_FOUNTAINS; i++)
	{
		if (s_iFountainFor[i] != 0)
		{
			Near_Fountain(i);
		}
	}
}

/** A fountain near the next player who has none and does not hide, on the ground in their view. */
static void Near_StartFountain()
{
	int slot = -1;
	for (int i = 0; i < NEAR_FOUNTAINS && slot == -1; i++)
	{
		slot = s_iFountainFor[i] == 0 ? i : -1;
	}
	for (int n = 0; n < MaxClients && slot != -1; n++)
	{
		s_iNearViewer = s_iNearViewer % MaxClients + 1;
		if (!Volley_Watches(s_iNearViewer) || Near_HasFountain(s_iNearViewer) || Near_Own(s_iNearViewer))
		{
			continue;
		}
		if (Near_Ground(s_iNearViewer, s_flFountain[slot], s_flFountainTop[slot]))
		{
			s_iFountainFor[slot] = s_iNearViewer;
			s_iFountainTick[slot] = 0;
		}
		return;
	}
}

static bool Near_HasFountain(int client)
{
	for (int i = 0; i < NEAR_FOUNTAINS; i++)
	{
		if (s_iFountainFor[i] == client)
		{
			return true;
		}
	}
	return false;
}

/** A spot on the ground 250 to 600 units in front of `client`, off their aim, and how far up a rocket can climb from it. */
static bool Near_Ground(int client, float ground[3], float &climb)
{
	float eye[3], look[3], angles[3], dir[3], pos[3], end[3];
	GetClientEyePosition(client, eye);
	GetClientEyeAngles(client, look);
	for (int attempt = 0; attempt < 4; attempt++)
	{
		angles[1] = look[1] + GetRandomFloat(18.0, 55.0) * (GetRandomInt(0, 1) == 0 ? -1.0 : 1.0);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		float reach = Near_Free(eye, dir, GetRandomFloat(NY_NEAR_LOW, 600.0));
		if (reach < NY_NEAR_LOW)
		{
			continue;
		}
		Volley_Along(eye, dir, reach, pos);
		end = pos;
		end[2] -= 400.0;
		TR_TraceRayFilter(pos, end, MASK_SOLID_BRUSHONLY, RayType_EndPoint, NYFx_TraceView);
		if (!TR_DidHit() || TR_StartSolid() || Sky_HitSky())
		{
			continue;
		}
		TR_GetEndPosition(ground);
		if (TR_GetPointContents(ground) & MASK_WATER)
		{
			continue;
		}
		ground[2] += 12.0;
		float over[3];
		over[2] = 1.0;
		climb = Near_Free(ground, over, NEAR_ROCKET_CLIMB);
		return true;
	}
	return false;
}

/** The next tick of a fountain: sparks out of the ground, then its rocket and that one's burst. */
static void Near_Fountain(int slot)
{
	int tick = s_iFountainTick[slot]++;
	float pos[3];
	pos = s_flFountain[slot];
	if (tick < NY_FOUNTAIN_ON)
	{
		if (tick % 2 == 0)
		{
			int clients[MAXPLAYERS + 1];
			float spray[3];
			spray = pos;
			spray[2] += 24.0 + float(tick / 2 % 3) * 28.0;
			int count = NYFx_Seeing(spray, NEAR_SEE, 0, false, clients);
			NYFx_Small(spray, clients, count, NY_ROOM_FOUNTAIN);
			if (tick % 8 == 0)
			{
				NYFx_Crackle(spray, clients, count);
			}
		}
		return;
	}
	float climb = s_flFountainTop[slot];
	int step = tick - NY_FOUNTAIN_ON;
	if (climb < 128.0) // a low roof: no rocket
	{
		s_iFountainFor[slot] = 0;
		return;
	}
	if (step < NEAR_ROCKET_ON)
	{
		float from[3], to[3];
		from = pos;
		to = pos;
		from[2] += climb * float(step) / float(NEAR_ROCKET_ON);
		to[2] += climb * float(step + 1) / float(NEAR_ROCKET_ON);
		if (step == 0)
		{
			NYFx_Whistle(pos, NEAR_SEE);
		}
		NYFx_Streak(from, to, NEAR_SEE, VOLLEY_TICK + 0.1, slot, -1);
		return;
	}
	s_iFountainFor[slot] = 0;
	pos[2] += climb;
	NYFx_Burst(pos, NY_KIND_MID, VOLLEY_SEE_BURST, 0, true);
	int clients[MAXPLAYERS + 1];
	int count = NYFx_Near(pos, NEAR_SEE, clients);
	for (int i = 0; i < count; i++)
	{
		Near_Light(pos, clients[i]);
	}
}

/** A short warm light at `pos` on the ground and walls around it, on the screen of `client`, not too often. */
void Near_Light(const float pos[3], int client)
{
	float now = GetGameTime();
	if (now < s_flNextLight[client])
	{
		return;
	}
	s_flNextLight[client] = now + NEAR_LIGHT_GAP;
	TE_Start("Dynamic Light");
	TE_WriteVector("m_vecOrigin", pos);
	TE_WriteNum("r", 255);
	TE_WriteNum("g", GetRandomInt(120, 220));
	TE_WriteNum("b", GetRandomInt(60, 220));
	TE_WriteNum("exponent", 4);
	TE_WriteFloat("m_fRadius", 500.0);
	TE_WriteFloat("m_fTime", 0.4);
	TE_WriteFloat("m_fDecay", 1000.0);
	TE_SendToClient(client);
}
