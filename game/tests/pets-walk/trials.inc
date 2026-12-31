// Part of pets-walk-test.sp: the trials of each bot, what the pet does on every tick, and the result lines.

Function Pets(const char[] name)
{
	Handle plugin = FindPluginByFile(PETS);
	return plugin == null || GetPluginStatus(plugin) != Plugin_Running ? INVALID_FUNCTION : GetFunctionByName(plugin, name);
}

/** pw_run <jumps per bot>: every way up and down with small, middle and big pets, then the jumps. */
Action Command_Run(int args)
{
	g_iJumps = GetCmdArgInt(1);
	g_iBots = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_Trial[client].step = Do_Nothing;
		if (!IsClientInGame(client) || !IsFakeClient(client) || GetClientTeam(client) != 2)
		{
			continue;
		}
		if (!IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
		}
		Soldier(client);
		g_Trial[client].number = -1;
		g_iBot[client] = g_iBots++;
	}
	if (g_iBots == 0 || Pets("Test_Pet") == INVALID_FUNCTION || !g_bRound)
	{
		LogMessage("PW cannot run: %d bots, pets_tf2 %s, round %s", g_iBots, Pets("Test_Pet") == INVALID_FUNCTION ? "missing" : "there", g_bRound ? "on" : "off");
		return Plugin_Handled;
	}
	Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Build"));
	Call_PushStringEx(g_sBuild, sizeof(g_sBuild), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
	Call_PushCell(sizeof(g_sBuild));
	Call_Finish();
	StopClock();
	g_iRounds = 6 * g_hWays.Length; // up and down with three pets
	g_bRuns = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && g_Trial[client].number == -1 && GetClientTeam(client) == 2)
		{
			Next(client);
		}
	}
	return Plugin_Handled;
}

/** A bot may choose to be a Spy, and the pet of a disguised Spy waits hidden (#1446). */
void Soldier(int client)
{
	if (TF2_GetPlayerClass(client) != TFClass_Soldier)
	{
		LogMessage("PW %N was class %d", client, TF2_GetPlayerClass(client));
		TF2_SetPlayerClass(client, TFClass_Soldier);
		TF2_RespawnPlayer(client);
	}
}

/** The next trial of this bot: its share of the ways, then its jumps. */
void Next(int client)
{
	int number = g_Trial[client].number + 1;
	Trial fresh;
	fresh.number = number;
	int job = number * g_iBots + g_iBot[client], jobs = (g_iRounds + g_iBots - 1) / g_iBots;
	bool jumps = number >= jobs;
	if (jumps && (number - jobs >= g_iJumps || g_hSpots.Length == 0))
	{
		g_Trial[client] = fresh;
		Call_Pet(client, -1);
		CheckDone();
		return;
	}
	if (!jumps && job >= g_iRounds)
	{
		g_Trial[client] = fresh;
		Next(client);
		return;
	}
	float at[3];
	if (jumps)
	{
		fresh.jump = true;
		int jump = (number - jobs) * g_iBots + g_iBot[client];
		fresh.kind = jump % 4;
		g_hSpots.GetArray((jump + jump / g_hSpots.Length) % g_hSpots.Length, at); // every kind at every place
	}
	else
	{
		Way way;
		fresh.way = job / 6;
		fresh.down = job % 2 == 1;
		fresh.kind = job % 6 / 2;
		g_hWays.GetArray(fresh.way, way);
		at = fresh.down ? way.high : way.low;
		fresh.goal = fresh.down ? way.low : way.high;
	}
	at[2] += 3.0;
	Soldier(client);
	TeleportEntity(client, at, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	fresh.type = Call_Pet(client, fresh.kind);
	fresh.step = Do_Settle;
	fresh.since = GetGameTime();
	g_Trial[client] = fresh;
}

int Call_Pet(int client, int kind)
{
	int type = 0;
	Function give = Pets("Test_Pet");
	if (give != INVALID_FUNCTION && kind >= 0)
	{
		Call_StartFunction(FindPluginByFile(PETS), give);
		Call_PushCell(client);
		Call_PushCell(kind);
		Call_Finish(type);
	}
	return type;
}

int Where(int client, float &least)
{
	int pet = -1;
	Function where = Pets("Test_Where");
	if (where != INVALID_FUNCTION)
	{
		Call_StartFunction(FindPluginByFile(PETS), where);
		Call_PushCell(client);
		Call_PushFloatRef(least);
		Call_Finish(pet);
	}
	return pet;
}

/** Where the pet is on the floor and how it goes, without its hops and height on top (walk-look.sp). */
void Bare(int client, int pet, float pos[3], float ang[3])
{
	bool has = false;
	Function bare = Pets("Test_Bare");
	if (bare != INVALID_FUNCTION) // the code before #2011 has no such thing
	{
		Call_StartFunction(FindPluginByFile(PETS), bare);
		Call_PushCell(client);
		Call_PushArrayEx(pos, 3, SM_PARAM_COPYBACK);
		Call_PushArrayEx(ang, 3, SM_PARAM_COPYBACK);
		Call_Finish(has);
	}
	if (!has)
	{
		// Not m_vecAbsOrigin: the engine works that one out later, so on some ticks it is still the place of the tick before (#5491).
		GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
		GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
		Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Feet"));
		Call_PushCell(client);
		Call_PushArray(ang, 3);
		Call_PushArrayEx(pos, 3, SM_PARAM_COPYBACK);
		Call_Finish();
	}
}

void CheckDone()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_Trial[client].step != Do_Nothing && IsClientInGame(client))
		{
			return;
		}
	}
	if (g_bRuns)
	{
		g_bRuns = false;
		LogMessage("PW done %s", g_sBuild);
	}
}

public void OnGameFrame()
{
	Legs_Frame();
	Calm_Frame();
	if (!g_bRuns)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_Trial[client].step <= Do_Wait || !IsClientInGame(client))
		{
			continue;
		}
		if (!IsPlayerAlive(client))
		{
			TF2_RespawnPlayer(client);
			g_Trial[client].number--;
			Next(client);
			continue;
		}
		if (g_Trial[client].step == Do_Settle)
		{
			if (GetGameTime() - g_Trial[client].since >= SETTLE)
			{
				Start(client);
			}
			continue;
		}
		Watch(client);
	}
}

void Start(int client)
{
	float least;
	int pet = Where(client, least);
	if (pet <= MaxClients)
	{
		LogMessage("PW FAIL %s: no pet of kind %s", g_sBuild, g_sKinds[g_Trial[client].kind]);
		Next(client);
		return;
	}
	float turned[3];
	Bare(client, pet, g_Trial[client].from, turned);
	g_Trial[client].last = g_Trial[client].from;
	g_Trial[client].start = g_Trial[client].from[2];
	g_Trial[client].step = Do_Go;
	g_Trial[client].since = GetGameTime();
	g_Trial[client].fromTime = GetGameTime();
	if (!g_Trial[client].jump)
	{
		float at[3];
		at = g_Trial[client].goal;
		at[2] += 3.0;
		TeleportEntity(client, at, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		return;
	}
	float at[3], vel[3];
	GetClientAbsOrigin(client, at);
	g_Trial[client].goal = at;
	at[2] += 8.0;
	// Every other jump is a long one: the pet has time for three looks for a path before its owner lands.
	bool far = g_Trial[client].number % 2 == 0;
	float way = GetRandomFloat(0.0, 2.0 * FLOAT_PI), speed = far ? 330.0 : 450.0;
	vel[0] = speed * Cosine(way);
	vel[1] = speed * Sine(way);
	vel[2] = far ? 1050.0 : 600.0;
	SetEntityFlags(client, GetEntityFlags(client) & ~FL_ONGROUND);
	SetEntPropEnt(client, Prop_Send, "m_hGroundEntity", -1);
	TeleportEntity(client, at, NULL_VECTOR, vel);
}

void Watch(int client)
{
	float now = GetGameTime(), least, pos[3], owner[3];
	int pet = Where(client, least);
	if (pet <= MaxClients)
	{
		Result(client, "gone");
		return;
	}
	float ang[3];
	Bare(client, pet, pos, ang);
	GetClientAbsOrigin(client, owner);
	Trial trial;
	trial = g_Trial[client];
	if (trial.there > 0.0)
	{
		Calm before;
		before = g_Calm[client];
		Calm_Look(client, pos);
		if (g_Calm[client].backs > before.backs)
		{
			Back(client, before, pos, owner, least);
		}
		if (now - trial.there > THERE)
		{
			Result(client, "there");
		}
		return;
	}
	trial.ticks++;

	char name[32];
	GetEntityClassname(pet, name, sizeof(name));
	bool walks = StrEqual(name, "titan_pet");
	trial.flew += walks ? 0 : 1;

	float step[2], tick = GetTickInterval();
	step[0] = pos[0] - trial.last[0];
	step[1] = pos[1] - trial.last[1];
	float moved = SquareRoot(step[0] * step[0] + step[1] * step[1]);
	if (GetVectorDistance(pos, trial.last) > 100.0)
	{
		trial.puts++;
		trial.went = 0.0;
		trial.from = pos;
		trial.fromTime = now;
	}
	else if (moved > 60.0 * tick)
	{
		trial.moving++;
		if (now - trial.went > 0.2)
		{
			trial.goes = now;
		}
		trial.went = now;
		float off = FloatAbs(Turned(ang[1] - RadToDeg(ArcTangent2(step[1], step[0]))));
		trial.aside += walks && moved > 100.0 * tick && off > 70.0 && now - trial.goes > TURN ? 1 : 0;
	}
	trial.last = pos;

	float from[3], to[3], hit[3];
	from = pos;
	from[2] += 30.0;
	to = pos;
	to[2] -= 1500.0;
	TR_TraceHullFilter(from, to, view_as<float>({ -8.0, -8.0, 0.0 }), view_as<float>({ 8.0, 8.0, 1.0 }), MASK_NPCSOLID, Filter_Map);
	if (TR_DidHit() && !TR_StartSolid())
	{
		TR_GetEndPosition(hit);
		float over = pos[2] - hit[2];
		bool under = over < -8.0 && trial.kind != Kind_Other;
		trial.sunk += under && trial.under ? 1 : 0;
		trial.under = under;
		trial.up += over > 24.0 ? 1 : 0;
		if (over > trial.highest)
		{
			trial.highest = over;
		}
	}

	bool stands = (GetEntityFlags(client) & FL_ONGROUND) != 0;
	float away = GetVectorDistance(pos, owner), near = 96.0 + (least - 62.0 > 0.0 ? (least - 62.0) * 1.2 : 0.0) + 40.0;
	bool there = stands && away <= near;
	if (trial.jump)
	{
		if (owner[2] - trial.goal[2] > trial.peak)
		{
			trial.peak = owner[2] - trial.goal[2];
		}
		if (trial.landed <= 0.0)
		{
			if (pos[2] - trial.start > trial.rise)
			{
				trial.rise = pos[2] - trial.start;
			}
			trial.from = pos;
			trial.fromTime = now;
			trial.begun = false;
			if (stands && now - trial.since > 0.3)
			{
				trial.landed = now;
			}
			there = false;
		}
	}
	if (GetVectorDistance(pos, trial.from) > 20.0)
	{
		if (!trial.begun)
		{
			trial.delay = now - trial.fromTime;
		}
		trial.begun = true;
		trial.from = pos;
		trial.fromTime = now;
	}
	else if (trial.begun && !there && now - trial.fromTime > trial.longest)
	{
		if (trial.longest < STOPPED && now - trial.fromTime >= STOPPED)
		{
			trial.stops++;
		}
		trial.longest = now - trial.fromTime;
	}
	g_Trial[client] = trial;
	if (there && trial.jump)
	{
		Result(client, "there");
	}
	else if (there)
	{
		g_Trial[client].there = now;
		Calm_Start(client, pos);
	}
	else if (now - (trial.jump && trial.landed > 0.0 ? trial.landed : trial.since) > PATIENCE)
	{
		Result(client, "late");
	}
}

float Turned(float angle)
{
	return angle - 360.0 * float(RoundToFloor((angle + 180.0) / 360.0));
}

/** What the pet does on this tick, in words for a line. */
void Doing(int client, char[] step, int maxlength)
{
	strcopy(step, maxlength, "-");
	Function doing = Pets("Test_Step");
	if (doing != INVALID_FUNCTION)
	{
		Call_StartFunction(FindPluginByFile(PETS), doing);
		Call_PushCell(client);
		Call_PushStringEx(step, maxlength, SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
		Call_PushCell(maxlength);
		Call_Finish();
	}
}

/** It came to its owner and turned back: where, and what it was doing. */
void Back(int client, const Calm before, const float pos[3], const float owner[3], float least)
{
	Calm calm;
	calm = g_Calm[client];
	char step[96];
	Doing(client, step, sizeof(step));
	LogMessage("PW back build=%s way=%d down=%d pet=%s after=%.2f off=%.0f,%.0f,%.0f away=%.0f least=%.0f was=%.2f,%.2f is=%.2f,%.2f starts=%d %s",
		g_sBuild, g_Trial[client].jump ? -1 : g_Trial[client].way, g_Trial[client].down, g_sKinds[g_Trial[client].kind],
		GetGameTime() - g_Trial[client].there, pos[0] - owner[0], pos[1] - owner[1], pos[2] - owner[2], Flat_Length(owner, pos), least,
		before.way[0], before.way[1], calm.way[0], calm.way[1], calm.starts, step);
}

/** One line for each trial; pets-walk.sh counts them. */
void Result(int client, const char[] how)
{
	Trial trial;
	trial = g_Trial[client];
	char name[64], what[32];
	Function named = Pets("Test_Name");
	if (named != INVALID_FUNCTION)
	{
		Call_StartFunction(FindPluginByFile(PETS), named);
		Call_PushCell(trial.type);
		Call_PushStringEx(name, sizeof(name), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
		Call_PushCell(sizeof(name));
		Call_Finish();
	}
	if (trial.jump)
	{
		strcopy(what, sizeof(what), trial.kind == Kind_Other ? "jump-other" : "jump");
	}
	else
	{
		Way way;
		g_hWays.GetArray(trial.way, way);
		FormatEx(what, sizeof(what), "%s-%s", g_sWays[way.kind], trial.down ? "down" : "up");
	}
	float after = (trial.there > 0.0 ? trial.there : GetGameTime()) - (trial.jump && trial.landed > 0.0 ? trial.landed : trial.since);
	LogMessage("PW trial build=%s what=%s way=%d pet=%s how=%s time=%.2f delay=%.2f stops=%d longest=%.2f puts=%d flew=%d sunk=%d up=%d highest=%.0f rise=%.0f aside=%d ticks=%d moving=%d air=%.1f peak=%.0f starts=%d backs=%d name=%s",
		g_sBuild, what, trial.jump ? -1 : trial.way, g_sKinds[trial.kind], how, after, trial.delay, trial.stops, trial.longest, trial.puts, trial.flew,
		trial.sunk, trial.up, trial.highest, trial.rise, trial.aside, trial.ticks, trial.moving, trial.landed > 0.0 ? trial.landed - trial.since : 0.0, trial.peak,
		trial.there > 0.0 ? g_Calm[client].starts : 0, trial.there > 0.0 ? g_Calm[client].backs : 0, name);
	Function reason = Pets("Test_Why");
	if (reason != INVALID_FUNCTION && !StrEqual(how, "there"))
	{
		char why[256];
		Call_StartFunction(FindPluginByFile(PETS), reason);
		Call_PushCell(client);
		Call_PushStringEx(why, sizeof(why), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
		Call_PushCell(sizeof(why));
		Call_Finish();
		LogMessage("PW why %s %s", how, why);
	}
	Next(client);
}
