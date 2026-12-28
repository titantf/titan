// Test plugin of slender-multi.sh: a boss and its copy (titantf/titan#3269), and the static death of a round with two
// bosses (#3270). It only logs what Slender Fortress says; the script judges it.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

public Plugin myinfo = { name = "Slender multi test" };

native int SF2_GetRoundState();
native bool SF2_IsClientEliminated(int client);
native int SF2_AddBoss(const char[] profile, int flags = 0, bool spawnCompanions = true, bool playSpawnSound = true);
native void SF2_RemoveBoss(int bossIndex);
native int SF2_GetBossMaster(int bossIndex);
native int SF2_BossIndexToEntIndex(int bossIndex);
native void SF2_SpawnBoss(int bossIndex, const float position[3]);

#define NO_TELEPORT (1 << 1)
#define ROUND_ACTIVE 3
#define MAX_BOSSES 64
#define SIDES 12
#define RING 170.0

enum Step
{
	Step_Copy,
	Step_Scare,
	Step_Static,
	Step_Done
}

Step g_Step;
int g_Bot, g_First = -1, g_Second = -1, g_Model = -1, g_Tries;
float g_Spot[3], g_Near[3], g_Far[3], g_Look[3], g_Until;
bool g_Ready, g_Hold;

public void OnPluginStart()
{
	CreateTimer(0.5, Look, _, TIMER_REPEAT);
}

public void OnConfigsExecuted()
{
	Set("nb_player_stop", 1);
	Set("tf_bot_reevaluate_class_in_spawnroom", 0);
	Set("tf_bot_keep_class_after_death", 1);
	LogMessage("Slender multi test: ready");
}

void Set(const char[] name, int value)
{
	ConVar cvar = FindConVar(name);
	if (cvar != null) cvar.SetInt(value);
	else LogMessage("Slender multi test: no setting %s", name);
}

public void SF2_OnClientScare(int client, int boss)
{
	if (g_Step != Step_Scare || client != g_Bot) return;
	LogMessage("Slender multi test: scare by the copy counts for %s", boss == g_First ? "its boss" : boss == g_Second ? "the copy" : "another boss");
	Next(Step_Static);
}

public void SF2_OnClientCaughtByBoss(int client, int boss)
{
	if (g_Step != Step_Static || client != g_Bot) return;
	LogMessage("Slender multi test: static death counts for %s", boss == g_Second ? "the static boss" : "another boss");
}

// The model of a death scene is made just before.
public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "prop_dynamic_override") || StrEqual(classname, "prop_dynamic")) g_Model = EntIndexToEntRef(entity);
}

public void SF2_OnClientStartDeathCam(int client, int boss)
{
	if (g_Step != Step_Static || client != g_Bot) return;
	int model = EntRefToEntIndex(g_Model);
	if (model == INVALID_ENT_REFERENCE) LogMessage("Slender multi test: no model in the death scene");
	else
	{
		float at[3];
		GetEntPropVector(model, Prop_Data, "m_vecAbsOrigin", at);
		float good = GetVectorDistance(at, g_Near), bad = GetVectorDistance(at, g_Far);
		LogMessage("Slender multi test: death scene at %s (%.0f and %.0f units away)", good < bad ? "the static boss" : "the other boss", good, bad);
	}
	Next(Step_Done);
}

void Next(Step step)
{
	g_Step = step;
	g_First = g_Second = -1;
	g_Until = 0.0;
	g_Hold = false;
	g_Tries = 0;
	if (step == Step_Done) LogMessage("Slender multi test: done");
}

bool IsBot(int client)
{
	return client > 0 && IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client);
}

// Holds the bosses and the bot in place, with the bot's eyes on the near boss.
public void OnGameFrame()
{
	if (!g_Hold || !IsBot(g_Bot)) return;
	TeleportEntity(g_Bot, g_Spot, g_Look, { 0.0, 0.0, 0.0 });
	Hold(g_Second, g_Near);
	if (g_Step == Step_Static) Hold(g_First, g_Far);
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_Hold || client != g_Bot) return Plugin_Continue;
	angles = g_Look;
	return Plugin_Changed;
}

void Hold(int boss, const float at[3])
{
	if (boss == -1) return;
	int entity = SF2_BossIndexToEntIndex(boss);
	if (entity > MaxClients && IsValidEntity(entity)) TeleportEntity(entity, at, NULL_VECTOR, { 0.0, 0.0, 0.0 });
}

Action Look(Handle timer)
{
	if (g_Step == Step_Done) return Plugin_Stop;
	if (SF2_GetRoundState() != ROUND_ACTIVE || !IsBot(g_Bot))
	{
		g_Ready = false;
		if (g_First != -1) Next(g_Step == Step_Scare ? Step_Copy : g_Step);
	}
	if (SF2_GetRoundState() != ROUND_ACTIVE) return Plugin_Continue;
	if (!g_Ready)
	{
		g_Ready = Prepare();
		return Plugin_Continue;
	}
	switch (g_Step)
	{
		case Step_Copy: Copy();
		case Step_Scare, Step_Static:
		{
			if (g_Step == Step_Static && g_First == -1) Two();
			else if (GetGameTime() >= g_Until) Late();
		}
	}
	return Plugin_Continue;
}

void Late()
{
	LogMessage("Slender multi test: nothing happened in step %d", g_Step);
	Clear();
	if (++g_Tries >= 3) Next(Step_Done);
	else
	{
		int tries = g_Tries;
		Next(g_Step == Step_Scare ? Step_Copy : g_Step);
		g_Tries = tries;
	}
}

void Clear()
{
	for (int i = 0; i < MAX_BOSSES; i++) SF2_RemoveBoss(i);
}

// The unique ID of a boss is the same as its index for the first ones of a map only, so some come and go first.
void Copy()
{
	if (g_First == -1)
	{
		Clear();
		for (int i = 0; i < 8; i++) SF2_RemoveBoss(SF2_AddBoss("multi-plain", NO_TELEPORT, false, false));
		g_First = SF2_AddBoss("multi-copy", NO_TELEPORT, false, false);
		g_Until = GetGameTime() + 20.0;
		if (g_First == -1) LogMessage("Slender multi test: the boss does not load");
		return;
	}
	for (int i = 0; i < MAX_BOSSES; i++)
	{
		if (i == g_First || SF2_GetBossMaster(i) != g_First) continue;
		LogMessage("Slender multi test: the boss has a copy");
		g_Second = i;
		g_Step = Step_Scare;
		g_Until = GetGameTime() + 15.0;
		SF2_SpawnBoss(i, g_Near);
		g_Hold = true;
		return;
	}
	if (GetGameTime() >= g_Until) Late();
}

// The boss without static has the lower index, and stands where the bot does not look.
void Two()
{
	Clear();
	g_First = SF2_AddBoss("multi-plain", NO_TELEPORT, false, false);
	g_Second = SF2_AddBoss("multi-static", NO_TELEPORT, false, false);
	LogMessage("Slender multi test: two bosses, the static one has the %s index", g_Second > g_First ? "higher" : "lower");
	SF2_SpawnBoss(g_First, g_Far);
	SF2_SpawnBoss(g_Second, g_Near);
	g_Hold = true;
	g_Until = GetGameTime() + 40.0;
}

// The bot goes to a place with room for a boss on two sides that are far apart.
bool Prepare()
{
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1) AcceptEntityInput(area, "Disable");
	g_Bot = 0;
	for (int client = 1; client <= MaxClients && g_Bot == 0; client++) if (IsBot(client)) g_Bot = client;
	if (g_Bot == 0) return false;
	float at[3];
	GetClientAbsOrigin(g_Bot, at);
	bool found = Room(at);
	int entity = -1;
	while (!found && (entity = FindEntityByClassname(entity, "info_player_teamspawn")) != -1)
	{
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		found = Room(at);
	}
	entity = -1;
	while (!found && (entity = FindEntityByClassname(entity, "item_*")) != -1)
	{
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		found = Room(at);
	}
	LogMessage("Slender multi test: %s", found ? "a place for the bot" : "no place for the bot");
	return found;
}

bool Room(const float at[3])
{
	float ground[3], side[SIDES][3];
	bool open[SIDES];
	if (!Ground(at, ground)) return false;
	for (int i = 0; i < SIDES; i++)
	{
		float turn = DegToRad(360.0 / SIDES * i), eye[3], hit[3];
		side[i] = ground;
		side[i][0] += Cosine(turn) * RING;
		side[i][1] += Sine(turn) * RING;
		eye = ground;
		eye[2] += 60.0;
		hit = side[i];
		hit[2] += 60.0;
		TR_TraceHullFilter(eye, hit, { -25.0, -25.0, -35.0 }, { 25.0, 25.0, 50.0 }, MASK_PLAYERSOLID, World);
		if (TR_DidHit() || !Ground(side[i], side[i])) continue;
		open[i] = FloatAbs(side[i][2] - ground[2]) <= 24.0;
	}
	for (int i = 0; i < SIDES; i++)
	{
		int other = (i + SIDES / 2) % SIDES;
		if (!open[i] || !open[other]) continue;
		g_Spot = ground;
		g_Near = side[i];
		g_Far = side[other];
		MakeVectorFromPoints(g_Spot, g_Near, g_Look);
		GetVectorAngles(g_Look, g_Look);
		g_Look[0] = g_Look[2] = 0.0;
		return true;
	}
	return false;
}

bool Ground(const float at[3], float ground[3])
{
	float from[3], to[3];
	from = at;
	from[2] += 40.0;
	to = at;
	to[2] -= 100.0;
	TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, World);
	if (!TR_DidHit() || TR_StartSolid()) return false;
	TR_GetEndPosition(ground);
	ground[2] += 2.0;
	return true;
}

bool World(int entity, int mask)
{
	return entity == 0;
}
