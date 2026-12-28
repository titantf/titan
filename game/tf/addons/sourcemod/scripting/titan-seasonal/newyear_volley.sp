// titan-seasonal: the one engine of both firework shows (titantf/titan#1540),
// the New Year's (newyear_show.sp) and the MvM victory's
// (fireworks_victory.sp): the first fireworks and the later ones together.
//   - Shells climb with a whistle and burst at different heights: three of four
//     inside the 3D skybox (newyear_skybox.sp, #1768), the others, and all on a
//     map without one, from the ground (all over the map, every other one near
//     RED for a victory). They are flares with a trail, as the first fireworks'
//     were (newyear_flares.sp); a player whose budget has no room for the
//     trail, and a server with no room for the flare, gets a streak from the
//     ground and only the burst in the sky.
//   - Every player gets as many bursts more as the plan (newyear_show_pure.sp)
//     has for them and the shells they see have not given: first the big ones,
//     which have a plan of their own, in the sky in front of them, else as a
//     ball over them; then the small ones around them (newyear_near.sp), with
//     fountains on the ground.
// Eight ticks a second, each with its even share of the plan, so there is
// always something in the sky. The limits are newyear_fx.sp's.

#define VOLLEY_AIMED      32      // bursts aimed at players per tick, on the whole server
#define VOLLEY_BIG        6       // of those, big ones: each looks at the sky for every player
#define VOLLEY_SHELLS     NY_FLARES // shells climbing at once
#define VOLLEY_CLIMB      2600.0  // a shell's highest climb, on maps open up to the top of the world
#define VOLLEY_SEE        6000.0  // a shell goes to players this close

static float s_flShellFrom[VOLLEY_SHELLS][3];
static float s_flShellTop[VOLLEY_SHELLS][3];
static int s_iShellFlight[VOLLEY_SHELLS]; // ticks of its climb; 0 = no shell
static int s_iShellTicks[VOLLEY_SHELLS];  // of those, behind it
static int s_iShellNumber[VOLLEY_SHELLS];
static bool s_bShellSky[VOLLEY_SHELLS];   // it climbs in the 3D skybox
static int s_iShellsUp;                   // launched so far: the next one's number
static int s_iVolleyTick;
static int s_iNextViewer;                 // whose turn it is
static int s_iBigs;                       // big bursts aimed at players so far

// Who watches and where their eyes are, looked up once a tick: every burst asks for all of them (#4632).
static bool s_bRound;                     // a tick is at work: the lists below hold
static bool s_bWatching[MAXPLAYERS + 1];
static float s_flEyes[MAXPLAYERS + 1][3];

/** Nothing is climbing and nobody is owed a burst: a show starts or ends, or the map does. */
void Volley_Reset()
{
	s_bRound = false;
	for (int i = 0; i < VOLLEY_SHELLS; i++)
	{
		s_iShellFlight[i] = 0;
		Flare_Remove(i);
	}
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_iNYOwed[client] = 0;
		g_iNYBigOwed[client] = 0;
	}
	Near_Reset();
}

/** A player the shows are for: in Low Performance Mode they get none of it, effects or sounds (titan/lowperf.inc). With outdated content they get all of it: every effect and sound is TF2's own. Bots only in a test on an empty server (NY_Watches). */
bool Volley_Watches(int client)
{
	if (client <= 0 || client > MaxClients)
	{
		return false;
	}
	if (s_bRound)
	{
		return s_bWatching[client];
	}
	if (!IsClientInGame(client))
	{
		return false;
	}
	bool human = !IsFakeClient(client);
	bool test = !human && (Fireworks_Testing() || NYShow_Testing());
	return NY_Watches(human, g_bNoFireworks[client], test && !IsClientSourceTV(client) && IsPlayerAlive(client), test, test ? Volley_Humans() : 0);
}

/** Where the eyes of a player who watches are. */
void Volley_Eyes(int client, float eye[3])
{
	if (s_bRound)
	{
		eye = s_flEyes[client];
		return;
	}
	GetClientEyePosition(client, eye);
}

/** A tick, or a second of the countdown, begins: nobody joins, leaves or moves until Volley_EndRound. */
void Volley_BeginRound()
{
	s_bRound = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_bWatching[client] = Volley_Watches(client);
		if (s_bWatching[client])
		{
			GetClientEyePosition(client, s_flEyes[client]);
		}
	}
	s_bRound = true;
}

void Volley_EndRound()
{
	s_bRound = false;
}

/** The humans on the server, the ones still joining too. */
static int Volley_Humans()
{
	int humans = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		humans += IsClientConnected(client) && !IsFakeClient(client) ? 1 : 0;
	}
	return humans;
}

/** An eighth of a second of `show`; false when it may not show anything. */
bool Volley_Tick(NyShow show, NyStage stage)
{
	if (!NYFx_Use(show, stage))
	{
		Volley_Reset();
		return false;
	}
	Volley_BeginRound();
	int tick = s_iVolleyTick++;
	int due = NY_Due(NY_PlanBursts(show, stage), tick);
	int bigDue = NY_Due(NY_PlanHeavy(show, stage), tick);
	for (int client = 1; client <= MaxClients; client++)
	{
		bool watches = Volley_Watches(client);
		g_iNYOwed[client] = !watches ? 0 : NY_Owed(g_iNYOwed[client], due, stage);
		g_iNYBigOwed[client] = !watches ? 0 : NY_Owed(g_iNYBigOwed[client], bigDue, stage);
	}
	Volley_Climb();
	Near_Tick(stage != NyStage_Light);
	for (int n = NY_Due(NY_PlanShells(show, stage), tick); n > 0; n--)
	{
		Volley_Shell(show);
	}
	int left = VOLLEY_AIMED;
	int bigLeft = VOLLEY_BIG;
	int first = s_iNextViewer;
	s_iNextViewer = (first + 1) % MaxClients;
	for (int n = 0; n < MaxClients; n++)
	{
		int client = (first + n) % MaxClients + 1;
		if ((g_iNYOwed[client] <= 0 && g_iNYBigOwed[client] <= 0) || !Volley_Watches(client))
		{
			continue;
		}
		if (left <= 0)
		{
			s_iNextViewer = client - 1; // starts the next tick
			break;
		}
		if (g_iNYBigOwed[client] > 0 && bigLeft > 0)
		{
			left--;
			bigLeft--;
			int before = g_iNYBigOwed[client];
			Volley_Aim(client, NY_BigKind(s_iBigs++));
			if (g_iNYBigOwed[client] >= before)
			{
				g_iNYBigOwed[client]--; // no sky in view or no room: not before the next one is due
			}
		}
		while (left > 0 && g_iNYOwed[client] > 0)
		{
			left--;
			int before = g_iNYOwed[client];
			Volley_Aim(client, NY_KIND_SPARK);
			if (g_iNYOwed[client] >= before)
			{
				break; // no spot or no room now: the next tick
			}
		}
	}
	NYFx_Count();
	Volley_EndRound();
	return true;
}

/** Sends a shell up in the sky or from the open ground, if there is a spot and the air is not full. */
static void Volley_Shell(NyShow show)
{
	int slot = -1;
	for (int i = 0; i < VOLLEY_SHELLS && slot == -1; i++)
	{
		slot = s_iShellFlight[i] == 0 ? i : -1;
	}
	float ground[3], burstZ;
	if (slot == -1)
	{
		return;
	}
	int number = s_iShellsUp++;
	s_iShellTicks[slot] = 0;
	s_iShellNumber[slot] = number;
	s_bShellSky[slot] = NY_IsSkyShell(number) && Skybox_ShellSpot(s_flShellFrom[slot], s_flShellTop[slot]);
	if (s_bShellSky[slot])
	{
		s_iShellFlight[slot] = NY_FLIGHT_MAX;
		Skybox_Launch(slot, s_flShellFrom[slot], s_flShellTop[slot], NY_FLIGHT_MAX);
		return;
	}
	if (!Volley_Spot(show, ground, burstZ))
	{
		return; // an indoor map: the bursts around the players only
	}
	float room = burstZ - ground[2];
	float climb = (room > VOLLEY_CLIMB ? VOLLEY_CLIMB : room) * NY_ShellHeight(number);
	s_flShellTop[slot] = ground;
	s_flShellTop[slot][2] += climb;
	s_flShellFrom[slot] = ground;
	if (climb > NY_FLARE_CLIMB)
	{
		s_flShellFrom[slot][2] += climb - NY_FLARE_CLIMB;
		climb = NY_FLARE_CLIMB;
	}
	s_iShellFlight[slot] = NY_Flight(climb);
	NYFx_Whistle(ground, VOLLEY_SEE);
	int clients[MAXPLAYERS + 1];
	int near = NYFx_Near(s_flShellFrom[slot], VOLLEY_SEE, clients);
	Flare_Launch(slot, s_flShellFrom[slot], climb, s_iShellFlight[slot], clients, near);
	Volley_Streak(slot);
}

/** Where the next shell goes up from: anywhere on the map, for a victory every other one near RED. */
static bool Volley_Spot(NyShow show, float ground[3], float &burstZ)
{
	if (show != NyShow_Victory)
	{
		return Sky_LaunchSpot(ground, burstZ);
	}
	if (s_iShellsUp % 2 == 0 && Sky_LaunchSpot(ground, burstZ))
	{
		return true;
	}
	return Victory_LaunchSpot(ground, burstZ) || Sky_LaunchSpot(ground, burstZ);
}

/** Every shell up climbs on; the ones at their top burst. */
static void Volley_Climb()
{
	for (int i = 0; i < VOLLEY_SHELLS; i++)
	{
		if (s_iShellFlight[i] == 0)
		{
			continue;
		}
		if (s_iShellTicks[i] < s_iShellFlight[i])
		{
			Volley_Streak(i);
			continue;
		}
		s_iShellFlight[i] = 0;
		Flare_Land(i, s_flShellTop[i]); // bursts where the flare is
		if (s_bShellSky[i])
		{
			Skybox_Burst(s_flShellTop[i], NY_BigKind(s_iShellNumber[i]), true);
		}
		else
		{
			NYFx_Burst(s_flShellTop[i], NY_BigKind(s_iShellNumber[i]), VOLLEY_SEE, 0, true);
		}
	}
}

/** The next tick's piece of a shell's climb, for the players who do not have its flare. */
static void Volley_Streak(int slot)
{
	if (s_bShellSky[slot])
	{
		s_iShellTicks[slot]++; // the game draws no beams in the 3D skybox
		return;
	}
	float from[3], to[3];
	from = s_flShellFrom[slot];
	to = from;
	float step = (s_flShellTop[slot][2] - from[2]) / float(s_iShellFlight[slot]);
	from[2] += step * float(s_iShellTicks[slot]++);
	to[2] = from[2] + step;
	NYFx_Streak(from, to, VOLLEY_SEE, VOLLEY_TICK + 0.1, s_iShellNumber[slot], slot);
}

/** A burst for `client`: a big one in the sky, else over them, a small one or one with no room up there around them. */
void Volley_Aim(int client, int kind)
{
	if (kind == NY_KIND_SPARK || (!Skybox_Aim(client, kind) && !Near_Ball(client, kind)))
	{
		Near_Aim(client);
	}
}

/** The spot `distance` units from `from` along `dir`. */
void Volley_Along(const float from[3], const float dir[3], float distance, float to[3])
{
	for (int axis = 0; axis < 3; axis++)
	{
		to[axis] = from[axis] + dir[axis] * distance;
	}
}
