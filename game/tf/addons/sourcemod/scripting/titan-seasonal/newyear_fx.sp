// titan-seasonal: how the fireworks (titantf/titan#1540: the New Year show,
// newyear_show.sp, and the MvM victory show, fireworks_victory.sp) put an
// effect on the players' screens and a sound in their ears, and the limits
// they keep.
//
// Every burst is a stock particle sent as a temp entity (TFParticleEffect) to
// the players who can see it: no entity, no edict. A temp entity cannot be
// taken back, so every effect is one that ends by itself within NY_FX_LIFE_MAX
// seconds (newyear_show_pure.sp). The flares of the shells are the shows' only
// entities (newyear_flares.sp).
//
// What one player's game has to draw has a limit: a budget of particles alive
// at once (NY_Budget: the first fireworks' level, #1768; less while an MvM wave
// runs), one for both shows, booked for every effect and trail they are sent;
// one that does not fit is not sent to them (a smaller one is, NY_PickBurst, or
// a streak in place of a flare). `titan_newyear_intensity`
// scales it, 0 = none; a player in Low Performance Mode is sent none of it
// (Volley_Watches). The sounds are newyear_fx_sound.sp's. The closing log lines
// give the effects launched and skipped, the most alive, the bursts and sounds per
// ten seconds and the edicts before and after.

#define NYFX_SLOTS        128     // effects one player can have alive
#define NYFX_ALIVE        512     // effects counted on the whole server
#define NYFX_WAIT         -2      // a player this many bursts ahead of the plan leaves others' alone
#define NYFX_BEAM         "materials/sprites/laserbeam.vmt"

// Of the volleys (newyear_volley.sp), here because newyear_near.sp needs them too.
#define VOLLEY_TICK       0.125   // 1.0 / NY_TICKS
#define VOLLEY_SEE_BURST  3500.0  // a burst goes to players this close
#define VOLLEY_WALL       64.0    // no burst closer to a wall or the sky

static ConVar s_cvIntensity;
static int s_iBeam;
static int s_iFxIndex[NY_FX];

// What the next effects are for (NYFx_Use).
NyShow g_nNYShow;
NyStage g_nNYStage;
static int s_iBudget;                 // particles one player may have alive
static int s_iShare;                  // and how many of those this stage fills

// Every player's budget, as the effects they have been sent; and the server's.
static float s_flEnds[MAXPLAYERS + 1][NYFX_SLOTS];
static int s_iWeights[MAXPLAYERS + 1][NYFX_SLOTS];
static float s_flAlive[NYFX_ALIVE];

int g_iNYOwed[MAXPLAYERS + 1];        // bursts of the plan each player has still to get (newyear_volley.sp)
int g_iNYBigOwed[MAXPLAYERS + 1];     // of those, big ones in the sky (a plan of their own: others' small ones must not use it up)
static float s_flTrails[MAXPLAYERS + 1][NY_TRAILS]; // when the trails they have alive end
static bool s_bGot[MAXPLAYERS + 1];   // had one since the last NYFx_Count
static int s_iDry[MAXPLAYERS + 1];    // ticks of the show since their last one

// The numbers of the closing log lines, for the New Year and for a victory.
enum
{
	NYNum_Launched,
	NYNum_Confetti,                   // of those, confetti
	NYNum_Full,                       // skipped: no room in anybody's budget
	NYNum_Spot,                       // skipped: no clear spot, or nobody to see it
	NYNum_MostAlive,
	NYNum_MostForOne,
	NYNum_MostParticles,
	NYNum_Edicts,                     // in use before the show
	NYNum_Bursts,
	NYNum_Seen,                       // the same, for every player who saw it
	NYNum_Sounds,
	NYNum_Heard,
	NYNum_Ticks,
	NYNum_Viewers,                    // players there at each tick, added up
	NYNum_Gap,                        // most ticks a player went without a burst
	NYNum_Flares,
	NYNum_MostFlares,                 // in the air at once
	NYNum_Big,                        // big bursts, for every player who saw them
	NYNum_Shrunk,                     // the same, but small for lack of room
	NYNUMS
}

static int s_iNumbers[2][NYNUMS];

static const int g_iNYBeamColors[][4] =
{
	{ 255, 80, 80, 200 },             // red, then blue: the first fireworks' flares
	{ 90, 160, 255, 200 },
	{ 255, 215, 0, 200 },
	{ 90, 255, 140, 200 },
	{ 230, 110, 255, 200 }
};

void NYFx_Init()
{
	s_cvIntensity = CreateConVar("titan_newyear_intensity", "1.0", "How much of the New Year fireworks and confetti each player is sent (1 = normal, 0 = countdown only)", _, true, 0.0, true, 2.0); // NY_MAX_INTENSITY
}

void NYFx_OnMapStart()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		for (int i = 0; i < NYFX_SLOTS; i++)
		{
			s_flEnds[client][i] = 0.0; // game time starts over with the map
		}
		for (int i = 0; i < NY_TRAILS; i++)
		{
			s_flTrails[client][i] = 0.0;
		}
	}
	for (int i = 0; i < NYFX_ALIVE; i++)
	{
		s_flAlive[i] = 0.0;
	}
	char name[64];
	for (int fx = 0; fx < NY_FX; fx++)
	{
		NY_FxName(fx, name, sizeof(name));
		s_iFxIndex[fx] = Titan_PrecacheParticle(name);
	}
	NYFx_SoundsOnMapStart();
	s_iBeam = PrecacheModel(NYFX_BEAM);
}

/** What the effects from here on are for; false when they may not show anything (`titan_newyear_intensity` 0). */
bool NYFx_Use(NyShow show, NyStage stage)
{
	g_nNYShow = show;
	g_nNYStage = stage;
	s_iBudget = NYFx_Budget(show);
	s_iShare = NY_StageBudget(s_iBudget, stage);
	return s_iShare > 0;
}

/** What one player may have alive now, in particles. */
int NYFx_Budget(NyShow show)
{
	return NY_Budget(show, s_cvIntensity.FloatValue);
}

/** Which of the two sets of numbers is this show's. */
int NYFx_Set(NyShow show)
{
	return show == NyShow_Victory ? 1 : 0;
}

void NYFx_Add(int number, int amount = 1)
{
	s_iNumbers[NYFx_Set(g_nNYShow)][number] += amount;
}

static void NYFx_Most(int number, int value)
{
	int set = NYFx_Set(g_nNYShow);
	if (value > s_iNumbers[set][number])
	{
		s_iNumbers[set][number] = value;
	}
}

/** The numbers of a show start over; the edicts "before" are the ones in use now. */
void NYFx_ResetNumbers(NyShow show)
{
	int set = NYFx_Set(show);
	for (int i = 0; i < NYNUMS; i++)
	{
		s_iNumbers[set][i] = 0;
	}
	s_iNumbers[set][NYNum_Edicts] = Fireworks_EdictsUsed();
	Skybox_ResetNumbers(set);
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iDry[client] = 0;
	}
}

/** An effect left out because the map has no clear spot for it. */
void NYFx_NoSpot()
{
	NYFx_Add(NYNum_Spot);
}

/** The end of a tick of a show: who is watching, and how long each has gone without a burst. */
void NYFx_Count()
{
	NYFx_Add(NYNum_Ticks);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Volley_Watches(client))
		{
			s_iDry[client] = 0;
			continue;
		}
		NYFx_Add(NYNum_Viewers);
		s_iDry[client] = s_bGot[client] ? 0 : s_iDry[client] + 1;
		s_bGot[client] = false;
		NYFx_Most(NYNum_Gap, s_iDry[client]);
	}
}

/** `amount` in `ticks` ticks of a show, per ten seconds. */
static float NYFx_PerTen(int amount, int ticks)
{
	return ticks == 0 ? 0.0 : float(amount) * 10.0 * float(NY_TICKS) / float(ticks);
}

/** The bursts and sounds since the numbers last started over, for a log line. */
void NYFx_Rates(NyShow show, char[] out, int maxlen)
{
	int set = NYFx_Set(show);
	int ticks = s_iNumbers[set][NYNum_Ticks];
	int viewers = s_iNumbers[set][NYNum_Viewers];
	Format(out, maxlen, "%d bursts and %d sounds in %d s, per 10 s %.0f and %.0f on the server, %.0f and %.0f for one player, longest without a burst in view %.1f s",
		s_iNumbers[set][NYNum_Bursts], s_iNumbers[set][NYNum_Sounds], ticks / NY_TICKS,
		NYFx_PerTen(s_iNumbers[set][NYNum_Bursts], ticks), NYFx_PerTen(s_iNumbers[set][NYNum_Sounds], ticks),
		NYFx_PerTen(s_iNumbers[set][NYNum_Seen], viewers), NYFx_PerTen(s_iNumbers[set][NYNum_Heard], viewers),
		float(s_iNumbers[set][NYNum_Gap]) / float(NY_TICKS));
}

/** The big bursts one player saw per ten seconds of the same time, and the ones that were small for lack of room. */
void NYFx_BigRates(NyShow show, float &big, float &shrunk)
{
	int set = NYFx_Set(show);
	big = NYFx_PerTen(s_iNumbers[set][NYNum_Big], s_iNumbers[set][NYNum_Viewers]);
	shrunk = NYFx_PerTen(s_iNumbers[set][NYNum_Shrunk], s_iNumbers[set][NYNum_Viewers]);
}

/** The effects and edicts of the same time, for a log line. */
void NYFx_Load(NyShow show, char[] out, int maxlen)
{
	int set = NYFx_Set(show);
	int full = s_iNumbers[set][NYNum_Full];
	int spot = s_iNumbers[set][NYNum_Spot];
	Format(out, maxlen, "%d effects launched (%d of them confetti), %d skipped (%d over the players' budgets, %d without a clear spot or view), highest alive at once %d on the server and %d for one player (about %d particles, budget now %d), %d flares, at most %d at once, edicts %d before and %d after (limit %d)",
		s_iNumbers[set][NYNum_Launched], s_iNumbers[set][NYNum_Confetti], full + spot, full, spot,
		s_iNumbers[set][NYNum_MostAlive], s_iNumbers[set][NYNum_MostForOne], s_iNumbers[set][NYNum_MostParticles],
		NYFx_Budget(show), s_iNumbers[set][NYNum_Flares], s_iNumbers[set][NYNum_MostFlares], s_iNumbers[set][NYNum_Edicts], Fireworks_EdictsUsed(), Fireworks_EdictLimit());
}

/** The players within `range` of `pos`; with `only`, that player alone. */
int NYFx_Near(const float pos[3], float range, int[] clients, int only = 0)
{
	int count = 0;
	int last = only != 0 ? only : MaxClients;
	for (int client = only != 0 ? only : 1; client <= last; client++)
	{
		if (!Volley_Watches(client))
		{
			continue;
		}
		float eye[3];
		Volley_Eyes(client, eye);
		if (GetVectorDistance(eye, pos) <= range)
		{
			clients[count++] = client;
		}
	}
	return count;
}

/**
 * Of those, the ones with a clear view of it; with `only`, that player alone.
 * `planned`: not the ones who have had more than their plan just now, which
 * also spares the server their traces.
 */
int NYFx_Seeing(const float pos[3], float range, int only, bool planned, int[] clients)
{
	int near = NYFx_Near(pos, range, clients, only);
	int count = 0;
	for (int i = 0; i < near; i++)
	{
		int client = clients[i];
		if (planned && NYFx_Ahead(client))
		{
			continue;
		}
		float eye[3];
		Volley_Eyes(client, eye);
		TR_TraceRayFilter(eye, pos, MASK_SOLID_BRUSHONLY, RayType_EndPoint, NYFx_TraceView);
		if (!TR_DidHit())
		{
			clients[count++] = client;
		}
	}
	return count;
}

/** This player has had more than their plan just now: others' bursts are not for them. */
bool NYFx_Ahead(int client)
{
	return g_iNYOwed[client] <= NYFX_WAIT;
}

/** The same for the big ones. */
bool NYFx_BigAhead(int client)
{
	return g_iNYBigOwed[client] <= NYFX_WAIT;
}

/** Particles of the shows this player has alive now. */
int NYFx_LoadOf(int client)
{
	return NY_Load(s_flEnds[client], s_iWeights[client], NYFX_SLOTS, GetGameTime());
}

/** Books a flare's trail for a player; false when they have NY_TRAILS already or this stage's share has no room for it. */
bool NYFx_TakeTrail(int client, int weight, float life)
{
	float now = GetGameTime();
	if (NY_Alive(s_flTrails[client], NY_TRAILS, now) >= NY_TRAILS
		|| !NY_Take(s_flEnds[client], s_iWeights[client], NYFX_SLOTS, now, weight, life, s_iShare))
	{
		return false;
	}
	NY_TakeVoice(s_flTrails[client], NY_TRAILS, now, life, NY_TRAILS);
	NYFx_Most(NYNum_MostParticles, NYFx_LoadOf(client));
	return true;
}

/** A flare went up: how many are in the air. */
void NYFx_CountFlare(int alive)
{
	NYFx_Add(NYNum_Flares);
	NYFx_Most(NYNum_MostFlares, alive);
}

/** A piece of a shell's climb: a thin beam for `life` seconds, for the players near it who do not have its flare (`shell` -1: it has none). */
void NYFx_Streak(const float from[3], const float to[3], float range, float life, int color, int shell)
{
	int clients[MAXPLAYERS + 1];
	int near = NYFx_Near(to, range, clients);
	int count = 0;
	for (int i = 0; i < near; i++)
	{
		if (shell == -1 || !Flare_SentTo(shell, clients[i]))
		{
			clients[count++] = clients[i];
		}
	}
	if (count > 0 && s_iBeam > 0)
	{
		TE_SetupBeamPoints(from, to, s_iBeam, 0, 0, 0, life, 5.0, 2.0, 0, 0.0, g_iNYBeamColors[color % sizeof(g_iNYBeamColors)], 0);
		TE_Send(clients, count);
	}
}

/**
 * One burst of `kind` at `pos` for the players who can see it, and its sounds.
 * With `only`, for that player alone and silent (the countdown, falling
 * confetti); a `shell` is heard by everyone within `range`. Returns who got one.
 */
int NYFx_Burst(const float pos[3], int kind, float range, int only = 0, bool shell = false)
{
	bool planned = only == 0 && kind < NY_KIND_CONFETTI;
	int clients[MAXPLAYERS + 1];
	int count = NYFx_Seeing(pos, range, only, planned && !shell, clients);
	int got = NYFx_Give(pos, kind, clients, count, planned);
	if (planned)
	{
		NYFx_BurstSounds(pos, shell, clients, shell ? NYFx_Near(pos, range, clients) : got);
	}
	return got;
}

/**
 * One burst of `kind` at `pos` for `clients`, each with the effect their own
 * budget has room for (NY_PickBurst), with a flash in it when it is a big one
 * or `glow`. A `planned` one counts in their plan. Returns how many got one:
 * they are the first of `clients` then.
 */
int NYFx_Give(const float pos[3], int kind, int[] clients, int count, bool planned, bool glow = false)
{
	int fx[MAXPLAYERS + 1];
	int roll = GetRandomInt(0, 1000);
	int got = 0, big = 0, shrunk = 0;
	for (int i = 0; i < count; i++)
	{
		int pick = NY_PickBurst(kind, NYFx_LoadOf(clients[i]), s_iBudget, s_iShare, roll);
		if (pick != -1)
		{
			big += NY_FxKind(pick) != NY_KIND_SPARK ? 1 : 0;
			shrunk += kind != NY_KIND_SPARK && NY_FxKind(pick) == NY_KIND_SPARK ? 1 : 0;
			clients[got] = clients[i];
			fx[got++] = pick;
		}
	}
	if (got == 0)
	{
		NYFx_Add(count == 0 ? NYNum_Spot : NYNum_Full);
		return 0;
	}
	for (int i = 0; i < got; i++)
	{
		int sent = fx[i];
		if (sent == -1)
		{
			continue; // with an earlier one
		}
		int group[MAXPLAYERS + 1];
		int size = 0;
		for (int j = i; j < got; j++)
		{
			if (fx[j] == sent)
			{
				group[size++] = clients[j];
				fx[j] = -1;
			}
		}
		NYFx_Send(sent, pos, group, size);
		if (glow || NY_FxKind(sent) == NY_KIND_OLD)
		{
			NYFx_Send(NY_PickFx(NY_KIND_GLOW, NY_BUDGET, 0), pos, group, size); // as the first fireworks had
		}
	}
	if (planned)
	{
		NYFx_Add(NYNum_Big, big);
		NYFx_Add(NYNum_Shrunk, shrunk);
		NYFx_Add(NYNum_Bursts);
		NYFx_Add(NYNum_Seen, got);
		for (int i = 0; i < got; i++)
		{
			g_iNYOwed[clients[i]]--;
			s_bGot[clients[i]] = true;
		}
	}
	return got;
}

/** A small extra effect (a fountain, the outside of a big ball) for the ones among `clients` with less than `percent` of this stage's share alive; no burst of the plan. */
void NYFx_Small(const float pos[3], const int[] clients, int count, int percent)
{
	int group[MAXPLAYERS + 1];
	int size = 0;
	for (int i = 0; i < count; i++)
	{
		if (NYFx_LoadOf(clients[i]) + NY_FX_SMALL <= s_iShare * percent / 100)
		{
			group[size++] = clients[i];
		}
	}
	if (size > 0)
	{
		NYFx_Send(NY_PickFx(NY_KIND_SPARK, NY_FX_SMALL, GetRandomInt(0, 1000)), pos, group, size);
	}
}

/** Sends one effect to `clients` and books it in their budgets and in the log's numbers. */
static void NYFx_Send(int fx, const float pos[3], const int[] clients, int count)
{
	if (fx == -1 || s_iFxIndex[fx] == INVALID_STRING_INDEX)
	{
		return;
	}
	float zero[3];
	TE_Start("TFParticleEffect");
	TE_WriteFloat("m_vecOrigin[0]", pos[0]);
	TE_WriteFloat("m_vecOrigin[1]", pos[1]);
	TE_WriteFloat("m_vecOrigin[2]", pos[2]);
	TE_WriteFloat("m_vecStart[0]", pos[0]);
	TE_WriteFloat("m_vecStart[1]", pos[1]);
	TE_WriteFloat("m_vecStart[2]", pos[2]);
	TE_WriteVector("m_vecAngles", zero);
	TE_WriteNum("m_iParticleSystemIndex", s_iFxIndex[fx]);
	TE_WriteNum("entindex", ZBLOOD_NO_ENTITY); // at a spot in the world
	TE_WriteNum("m_iAttachType", 2); // PATTACH_CUSTOMORIGIN
	TE_WriteNum("m_iAttachmentPointIndex", 0);
	TE_WriteNum("m_bResetParticles", 0);
	TE_WriteNum("m_bCustomColors", 0);
	TE_WriteNum("m_bControlPoint1", 0);
	TE_Send(clients, count);

	float now = GetGameTime();
	float life = NY_FxLife(fx);
	for (int i = 0; i < count; i++)
	{
		int client = clients[i];
		NY_Take(s_flEnds[client], s_iWeights[client], NYFX_SLOTS, now, NY_FxWeight(fx), life, s_iBudget);
		NYFx_Most(NYNum_MostForOne, NY_Alive(s_flEnds[client], NYFX_SLOTS, now));
		NYFx_Most(NYNum_MostParticles, NYFx_LoadOf(client));
	}
	NYFx_Add(NYNum_Launched);
	if (NY_FxKind(fx) >= NY_KIND_CONFETTI)
	{
		NYFx_Add(NYNum_Confetti);
	}
	for (int i = 0; i < NYFX_ALIVE; i++)
	{
		if (s_flAlive[i] <= now)
		{
			s_flAlive[i] = now + life;
			break;
		}
	}
	NYFx_Most(NYNum_MostAlive, NY_Alive(s_flAlive, NYFX_ALIVE, now));
}
