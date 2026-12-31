// Part of pets-walk-test.sp: does a pet come to rest in one go (titantf/titan#2023)? An owner stands, walks, stops,
// turns and walks into their pet. While they stand still, the pet may go once to its place: a second start, or a turn
// back on its way, is what looks as if it paces. The ways and the flat floor of the other trials are watched for it too.

#define CALM_WALK   1.5    // seconds that the owner walks
#define CALM_STAND  2.5    // and stands, the pet has come to rest long before
#define CALM_TURN   1.5    // and stands after a turn
#define CALM_REST   0.15   // the walking entity moves on some ticks only: it stands after this long
#define CALM_LEAST  4.0    // units: less is no start
#define CALM_PART   8.0    // units: the parts of its way whose directions are compared
#define CALM_ALL    8      // trials in one round: four kinds of pets, a fast and a slow owner
#define CALM_TRIES  3
#define CALM_PLACES 200    // places for a big pet next to an owner at each end of the flat floors

enum { Calm_None, Calm_Settle, Calm_Walk, Calm_Stop, Calm_Turned, Calm_Into, Calm_After };

enum struct Calm
{
	float last[3];
	float part[3];  // where this part of its way began
	float way[2];   // the direction of the part before
	bool has;       // there is one
	bool goes;
	bool counted;   // this start
	float start[3];
	float went;     // when it last moved
	int starts;
	int backs;      // parts that went back
	int puts;
}

enum struct Stroll
{
	int step;       // Calm_*
	int job;
	int tries;
	int type;
	float since;
	bool still;     // the owner has come to a stop
	float goal[3];
	float yaw;
	float go;       // the owner walks this fast
	float from[3];  // the owner at the start of this walk
	float far;      // how far they go now
	float walked[2];
	int starts[3];  // after the owner stopped, turned, and walked into it
	int backs[3];
	float met;      // to the least distance, when the owner stopped: below 0 they walked into it
	float nearest;  // and the nearest after that
	int place;
	char was[96];   // what the pet did on the tick before
	float away;     // where it rested
	int flew;
	int puts;
}

Calm g_Calm[MAXPLAYERS + 1];
Stroll g_Stroll[MAXPLAYERS + 1];
ArrayList g_hCalms; // job, tries
bool g_bCalm;

/** From here on, a pet that moves already has its first start still to come. */
void Calm_Start(int client, const float pos[3])
{
	Calm fresh;
	fresh.last = pos;
	fresh.part = pos;
	fresh.start = pos;
	fresh.goes = g_Calm[client].goes;
	fresh.went = g_Calm[client].went;
	fresh.puts = g_Calm[client].puts;
	g_Calm[client] = fresh;
}

/** Every tick. */
void Calm_Look(int client, const float pos[3])
{
	Calm calm;
	calm = g_Calm[client];
	float now = GetGameTime(), moved = Flat_Length(calm.last, pos);
	if (GetVectorDistance(pos, calm.last) > 100.0)
	{
		Calm_Start(client, pos);
		g_Calm[client].puts++;
		return;
	}
	if (moved > 60.0 * GetTickInterval())
	{
		if (!calm.goes)
		{
			calm.goes = true;
			calm.counted = false;
			calm.start = calm.last;
		}
		calm.went = now;
	}
	else if (calm.goes && now - calm.went > CALM_REST)
	{
		calm.goes = false;
	}
	calm.last = pos;
	if (calm.goes && !calm.counted && Flat_Length(calm.start, pos) > CALM_LEAST)
	{
		calm.counted = true;
		calm.starts++;
	}
	float part = Flat_Length(calm.part, pos);
	if (part > CALM_PART)
	{
		float way[2];
		way[0] = (pos[0] - calm.part[0]) / part;
		way[1] = (pos[1] - calm.part[1]) / part;
		if (calm.has && way[0] * calm.way[0] + way[1] * calm.way[1] < -0.5)
		{
			calm.backs++;
		}
		calm.has = true;
		calm.way = way;
		calm.part = pos;
	}
	g_Calm[client] = calm;
}

float Flat_Length(const float from[3], const float to[3])
{
	float x = to[0] - from[0], y = to[1] - from[1];
	return SquareRoot(x * x + y * y);
}

/** pw_calm <rounds>: every kind of pet with a fast and a slow owner on the flat floors. */
Action Command_Calm(int args)
{
	Flats();
	if (g_hFlats.Length == 0 || Pets("Test_Pet") == INVALID_FUNCTION || g_bRuns || g_bLegs)
	{
		LogMessage("PW calm cannot run: %d flat places", g_hFlats.Length);
		return Plugin_Handled;
	}
	g_hCalms.Clear();
	int jobs = GetCmdArgInt(1) * CALM_ALL;
	for (int i = 0; i < jobs; i++)
	{
		int job[2];
		job[0] = i;
		g_hCalms.PushArray(job);
	}
	LogMessage("PW calm on %d flat places, %d trials", g_hFlats.Length, jobs);
	StopClock();
	g_bCalm = true;
	bool looked = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_Stroll[client].step = Calm_None;
		if (IsClientInGame(client) && IsFakeClient(client) && GetClientTeam(client) == 2)
		{
			if (!looked)
			{
				looked = true;
				Calm_Places(client);
			}
			Calm_Next(client);
		}
	}
	return Plugin_Handled;
}

/** Where the plugin puts a big pet next to its owner there must be room for it (titantf/titan#5491). */
void Calm_Places(int client)
{
	Call_Pet(client, 2);
	int all = 0;
	for (int i = 0; i < 2 * g_hFlats.Length; i++)
	{
		float flat[6], goal[3];
		g_hFlats.GetArray(i / 2, flat);
		for (int k = 0; k < 3; k++)
		{
			goal[k] = flat[k + (i % 2) * 3];
		}
		int bad = 0;
		Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Places"));
		Call_PushCell(client);
		Call_PushArray(goal, sizeof(goal));
		Call_PushCell(CALM_PLACES);
		Call_Finish(bad);
		all += bad;
		if (bad > 0)
		{
			LogMessage("PW FAIL %s: %d of %d places for a big pet next to %.0f %.0f %.0f are in or against a wall", g_sBuild, bad, CALM_PLACES,
				goal[0], goal[1], goal[2]);
		}
	}
	LogMessage("PW calm places: %d of %d in or against a wall", all, 2 * g_hFlats.Length * CALM_PLACES);
}

void Calm_Next(int client)
{
	Stroll fresh;
	g_Stroll[client] = fresh;
	if (g_hCalms.Length > 0)
	{
		int job[2];
		g_hCalms.GetArray(0, job);
		g_hCalms.Erase(0);
		fresh.job = job[0];
		fresh.tries = job[1];
		float flat[6], from[3];
		fresh.place = (job[0] + job[1]) % g_hFlats.Length;
		g_hFlats.GetArray(fresh.place, flat);
		for (int k = 0; k < 3; k++)
		{
			from[k] = flat[k];
			fresh.goal[k] = flat[k + 3];
		}
		from[2] += 3.0;
		Soldier(client);
		TeleportEntity(client, from, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		fresh.type = Call_Pet(client, fresh.job % 4);
		fresh.step = Calm_Settle;
		fresh.since = GetGameTime();
		fresh.nearest = 99999.0;
		g_Stroll[client] = fresh;
		g_Calm[client].puts = 0;
		return;
	}
	Call_Pet(client, -1);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Stroll[i].step != Calm_None)
		{
			return;
		}
	}
	if (g_bCalm)
	{
		g_bCalm = false;
		LogMessage("PW calm done %s", g_sBuild);
	}
}

/** Later once more, at another place. */
void Calm_Again(int client, const char[] why)
{
	int job[2];
	job[0] = g_Stroll[client].job;
	job[1] = g_Stroll[client].tries + 1;
	if (job[1] < CALM_TRIES)
	{
		g_hCalms.PushArray(job);
	}
	else
	{
		LogMessage("PW FAIL %s: calm trial %d could not be done: %s", g_sBuild, job[0], why);
	}
	Calm_Next(client);
}

void Calm_Frame()
{
	if (!g_bCalm)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_Stroll[client].step == Calm_None || !IsClientInGame(client))
		{
			continue;
		}
		float least;
		int pet = Where(client, least);
		if (!IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
			Calm_Again(client, "its owner died");
		}
		else if (pet > MaxClients)
		{
			Calm_Watch(client, pet, least);
		}
		else if (GetGameTime() - g_Stroll[client].since > 0.5)
		{
			Calm_Again(client, "no pet");
		}
	}
}

/** The owner's walk, from OnPlayerRunCmd. */
void Calm_Command(int client, float vel[3], float angles[3])
{
	if (g_bCalm && g_Stroll[client].step != Calm_None)
	{
		vel[0] = g_Stroll[client].go;
		angles[0] = 0.0;
		angles[1] = g_Stroll[client].yaw;
		angles[2] = 0.0;
	}
}

void Calm_Watch(int client, int pet, float least)
{
	Stroll walk;
	walk = g_Stroll[client];
	float now = GetGameTime(), pos[3], ang[3], owner[3], speed[3];
	Bare(client, pet, pos, ang);
	GetClientAbsOrigin(client, owner);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", speed);
	bool fast = walk.job % CALM_ALL < 4;
	char name[64];
	GetEntityClassname(pet, name, sizeof(name));
	if (walk.step == Calm_Settle)
	{
		if (now - walk.since < SETTLE + 0.5)
		{
			return;
		}
		walk.step = Calm_Walk;
		walk.since = now;
		walk.from = owner;
		walk.go = fast ? 240.0 : 100.0;
		walk.yaw = RadToDeg(ArcTangent2(walk.goal[1] - owner[1], walk.goal[0] - owner[0]));
		Calm_Start(client, pos);
		g_Stroll[client] = walk;
		return;
	}
	int puts = g_Calm[client].puts;
	float last[3];
	last = g_Calm[client].last;
	Calm_Look(client, pos);
	if (g_Calm[client].puts > puts)
	{
		LogMessage("PW put build=%s place=%d pet=%s step=%d after=%.2f from=%.0f,%.0f,%.0f to=%.0f,%.0f,%.0f owner=%.0f,%.0f,%.0f %s",
			g_sBuild, walk.place, g_sKinds[walk.job % 4], walk.step, now - walk.since, last[0], last[1], last[2], pos[0], pos[1], pos[2],
			owner[0], owner[1], owner[2], walk.was);
	}
	Doing(client, walk.was, sizeof(walk.was));
	walk.flew += StrEqual(name, "titan_pet") ? 0 : 1;
	float away = Flat_Length(owner, pos);
	int part = walk.step == Calm_Stop ? 0 : (walk.step == Calm_Turned ? 1 : 2);
	if (walk.step == Calm_Walk || walk.step == Calm_Into)
	{
		float gone = Flat_Length(walk.from, owner);
		bool into = walk.step == Calm_Into;
		if (now - walk.since >= (into ? 3.0 : CALM_WALK) || (into ? gone >= walk.far : Flat_Length(owner, walk.goal) < 50.0))
		{
			walk.walked[into ? 1 : 0] = gone;
			walk.go = 0.0;
			walk.still = false;
			walk.since = now;
			walk.step++;
		}
	}
	else if (!walk.still)
	{
		if (SquareRoot(speed[0] * speed[0] + speed[1] * speed[1]) < 10.0 || now - walk.since > 1.0)
		{
			walk.still = true;
			walk.since = now;
			walk.met = walk.step == Calm_Stop ? away - least : walk.met;
			Calm_Start(client, pos);
		}
	}
	else
	{
		if (walk.step == Calm_Stop && away - least < walk.nearest)
		{
			walk.nearest = away - least;
		}
		if (now - walk.since >= (walk.step == Calm_Turned ? CALM_TURN : CALM_STAND))
		{
			walk.starts[part] = g_Calm[client].starts;
			walk.backs[part] = g_Calm[client].backs;
			walk.since = now;
			walk.step++;
			if (walk.step == Calm_Turned)
			{
				if (walk.walked[0] < 60.0)
				{
					Calm_Again(client, "its owner could not walk");
					return;
				}
				walk.away = away;
				walk.yaw = Turned(walk.yaw + 90.0);
				Calm_Start(client, pos);
			}
			else if (walk.step == Calm_Into)
			{
				walk.from = owner;
				walk.far = away + 20.0 < 200.0 ? away + 20.0 : 200.0;
				walk.go = fast ? 240.0 : 100.0;
				walk.yaw = RadToDeg(ArcTangent2(pos[1] - owner[1], pos[0] - owner[0]));
			}
			else
			{
				walk.puts = g_Calm[client].puts;
				Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Name"));
				Call_PushCell(walk.type);
				Call_PushStringEx(name, sizeof(name), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
				Call_PushCell(sizeof(name));
				Call_Finish();
				LogMessage("PW calm build=%s pet=%s owner=%s stop=%d turn=%d into=%d backstop=%d backturn=%d backinto=%d met=%.0f nearest=%.0f away=%.0f after=%.0f least=%.0f walked=%.0f walkedinto=%.0f puts=%d flew=%d tries=%d place=%d name=%s",
					g_sBuild, g_sKinds[walk.job % 4], fast ? "fast" : "slow", walk.starts[0], walk.starts[1], walk.starts[2],
					walk.backs[0], walk.backs[1], walk.backs[2], walk.met, walk.nearest, walk.away, away, least, walk.walked[0], walk.walked[1],
					walk.puts, walk.flew, walk.tries, walk.place, name);
				Calm_Next(client);
				return;
			}
		}
	}
	g_Stroll[client] = walk;
}
