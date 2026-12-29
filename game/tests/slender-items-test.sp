// Uses consumables in every state of a Slender Fortress round, for game/tests/slender-items.sh. Never on a live server.
//
// The table is in slender-items/steps.sp: one text line per step, "<second> <verb> <words>". The people are the bots
// "Person 1" to "Person 8". consumables/verdicts.sp judges each use by what titan-consumables logs for it.
//
//   use <p> <item> <expect> <probe> <on> <off>    as the Use button of the inventory (expect: see consumables-test.sp)
//   slot <p> <item> <expect> <probe> <on> <off>   as sm_c 1, where the stand-in for the website has the Anomaly
//   said <p> <item> <word>                        the log lines of the last use have this word
//   probe <p> <probe> <0|1>                       one look at the game; Person 0 = the map
//   role <p> <in|pool|ghost|escape|proxy|deathcam|away>    by the mode's own commands and natives; away = to spectator, as AFK
//   to <p> <q>   where Person q stands            stand <p>   alive on their own open spot, 0 = everybody
//   heavy <p>    gravity 1.0, which the mode sets at each jump
//   kill <p>     cmd <words>     rule <words>     win         count
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/slender>

#define PEOPLE 8
#define SPOTS 32
#define SETTLE 4.0   // seconds a use is watched at least
#define FRONT 200.0
#define LOOK 0.5     // seconds an effect may take to show
#define BOSS "hypersnatcher_nerfed" // of the boss pack that is always loaded; it has proxies
#define BOSS_CAMERA "slenderman"    // of the same pack, with a death cam of 1.25 and 2.6 seconds
#define BOSS_STAYS_AWAY 2           // SFF_NOTELEPORT of sf2.inc: the boss never comes out
#define BOSS_PROXIES (1 << 7)        // SFF_PROXIES: the mode takes people as proxies of the boss
#define BOSS_COPIES (1 << 13)        // SFF_COPIES: the mode adds copies of the boss, and those do come out and kill
#define FIELD_MODEL "models/props_gameplay/weight_scale.mdl" // what an Anomaly puts down

native int SF2_AddBoss(const char[] profile, int flags = 0, bool spawnCompanions = true, bool playSpawnSound = true);
native int SF2_BossIndexToBossID(int bossIndex);
native int SF2_GetBossFlags(int bossIndex);
native int SF2_SetBossFlags(int bossIndex, int flags);
native void SF2_ClientForceProxy(int client, int bossID, const float pos[3], int spawnPoint = -1);
native void SF2_ClientStartDeathCam(int client, int bossIndex, const float lookAt[3], bool antiCamp = false);

enum struct Step
{
	float at;
	char text[128];
}

enum struct Use
{
	float at;
	int person;
	char fn[40];
	char expect[40];
	char probe[48];
	float on;
	float off;
	int before;
	float where[3];
	int cash;
	bool looked;
	bool saw;       // the probe was on when it should be
	bool stayed;    // and still on when it should be over
	char lines[384];
	char state[256]; // of the person when nothing of the effect was there
	bool done;
}

ArrayList g_steps;
ArrayList g_uses;
int g_iNext;
float g_flBase = -1.0;
float g_vSpot[SPOTS][3];
int g_iSpots;
int g_iBad;
int g_iRound = -2;   // the last round state that was logged
GlobalForward g_hUse;
StringMap g_spent;   // "<p> <item>" the plugin says it spent, and gave back
StringMap g_back;

public Plugin myinfo = { name = "Slender items test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

#include "slender-items/steps.sp"
#include "slender-items/deaths.sp"
#include "slender-items/roles.sp"
#include "consumables/people.sp"
#include "consumables/verdicts.sp"

public APLRes AskPluginLoad2(Handle self, bool late, char[] error, int err_max)
{
	TitanSlender_MarkOptional();
	MarkNativeAsOptional("SF2_AddBoss");
	MarkNativeAsOptional("SF2_BossIndexToBossID");
	MarkNativeAsOptional("SF2_ClientForceProxy");
	MarkNativeAsOptional("SF2_ClientStartDeathCam");
	MarkNativeAsOptional("SF2_GetBossFlags");
	MarkNativeAsOptional("SF2_SetBossFlags");
	return APLRes_Success;
}

public void OnPluginStart()
{
	CreateConVar("sm_servertype", "Slender Fortress", "titan-server is not in this test");
	g_hUse = new GlobalForward("TitanItems_OnItemUse", ET_Hook, Param_Cell, Param_String, Param_String, Param_String, Param_String);
	g_uses = new ArrayList(sizeof(Use));
	g_spent = new StringMap();
	g_back = new StringMap();
	RegServerCmd("ct_start", Command_Start);
	RegServerCmd("ct_people", Command_People);
	HookEvent("player_changename", Event_Rename);
	HookEvent("player_death", Event_Death);
	CreateTimer(0.1, Timer_Run, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_flBase = -1.0;
	LogMessage("CTEST loaded %s", map);
}

public void OnGameFrame()
{
	TitanSlenderRound state = TitanSlender_Round();
	if (view_as<int>(state) != g_iRound)
	{
		char name[16];
		g_iRound = view_as<int>(state);
		TitanSlender_RoundName(state, name, sizeof(name));
		LogMessage("CTEST round %s", name);
	}
}

/** The people do nothing on their own. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (g_flBase < 0.0 || NumberOf(client) == 0)
	{
		return Plugin_Continue;
	}
	buttons = 0;
	impulse = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	return Plugin_Changed;
}

/** ct_start <waiting|main|next>: a part of the table, from second 0. */
public Action Command_Start(int args)
{
	char part[16];
	GetCmdArg(1, part, sizeof(part));
	int area = -1;
	while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1)
	{
		AcceptEntityInput(area, "Disable"); // nobody wins the round
	}
	delete g_steps;
	g_steps = new ArrayList(sizeof(Step));
	g_iNext = 0;
	Steps(part);
	FindSpots();
	g_flBase = GetEngineTime();
	LogMessage("CTEST starts: %s, %d steps, %d open spots", part, g_steps.Length, g_iSpots);
	return Plugin_Handled;
}

/** One line of the table. The lines may stand in any order. */
void S(const char[] line)
{
	Step step;
	char at[16];
	int rest = BreakString(line, at, sizeof(at));
	step.at = StringToFloat(at);
	strcopy(step.text, sizeof(step.text), line[rest]);
	int i = g_steps.Length;
	while (i > 0 && view_as<float>(g_steps.Get(i - 1, 0)) > step.at)
	{
		i--;
	}
	if (i == g_steps.Length)
	{
		g_steps.PushArray(step);
		return;
	}
	g_steps.ShiftUp(i);
	g_steps.SetArray(i, step);
}

public Action Timer_Run(Handle timer)
{
	float now = GetEngineTime();
	while (g_flBase > 0.0 && g_iNext < g_steps.Length)
	{
		Step step;
		g_steps.GetArray(g_iNext, step);
		if (now < g_flBase + step.at)
		{
			break;
		}
		g_iNext++;
		RunStep(step.text);
		if (strncmp(step.text, "heavy", 5) == 0)
		{
			break; // the item answers a jump in the next frame, so a look must not come in this one (#5043)
		}
	}
	for (int i = 0; i < g_uses.Length; i++)
	{
		Use use;
		g_uses.GetArray(i, use);
		if (use.done)
		{
			continue;
		}
		if (use.on > 0.0 && !use.looked && now >= use.at + use.on)
		{
			use.saw = Probe(use.person, use.probe);
			use.looked = use.saw || now >= use.at + use.on + LOOK;
			if (use.looked && !use.saw)
			{
				Look(use.person, use.state, sizeof(use.state));
			}
			g_uses.SetArray(i, use);
		}
		float end = use.on + LOOK > use.off ? use.on + LOOK : use.off;
		if (now >= use.at + (end > SETTLE ? end : SETTLE))
		{
			use.stayed = use.off > 0.0 && Probe(use.person, use.probe);
			use.done = true;
			g_uses.SetArray(i, use);
			Judge(use);
		}
	}
	return Plugin_Continue;
}

void RunStep(const char[] text)
{
	char part[8][48];
	int count = ExplodeString(text, " ", part, sizeof(part), sizeof(part[]));
	int number = StringToInt(part[1]), client = number > 0 ? Person(number) : 0;
	if (StrEqual(part[0], "probe") && count == 4)
	{
		bool wanted = part[3][0] == '1', is = Probe(number, part[2]);
		char state[256];
		if (is != wanted)
		{
			Look(number, state, sizeof(state));
		}
		Result(is == wanted, "Person %d: %s is %s%s", number, part[2], wanted ? "on" : "off", state);
	}
	else if (StrEqual(part[0], "said") && count == 4)
	{
		Said(number, part[2], part[3]);
	}
	else if (StrEqual(part[0], "stand"))
	{
		for (int i = 1; i <= PEOPLE; i++)
		{
			if (number == 0 || i == number)
			{
				Stand(i);
			}
		}
	}
	else if (StrEqual(part[0], "cmd"))
	{
		ServerCommand("%s", text[4]);
	}
	else if (StrEqual(part[0], "rule"))
	{
		Rule(text[5]);
	}
	else if (StrEqual(part[0], "win"))
	{
		Win();
	}
	else if (StrEqual(part[0], "count"))
	{
		Count();
	}
	else if (client == 0)
	{
		Result(false, "nobody for the step: %s", text);
	}
	else if ((StrEqual(part[0], "use") || StrEqual(part[0], "slot")) && count == 7)
	{
		StartUse(number, part[2], part[3], part[4], StringToFloat(part[5]), StringToFloat(part[6]));
		Press(client, part[2], part[0][0] == 's');
	}
	else if (StrEqual(part[0], "role"))
	{
		Role(client, part[2]);
	}
	else if (StrEqual(part[0], "to"))
	{
		int other = Person(StringToInt(part[2]));
		float pos[3];
		if (other)
		{
			GetClientAbsOrigin(other, pos);
			TeleportEntity(client, pos, NULL_VECTOR, { 0.0, 0.0, 0.0 });
		}
	}
	else if (StrEqual(part[0], "heavy"))
	{
		SetEntityGravity(client, 1.0);
	}
	else if (StrEqual(part[0], "kill"))
	{
		ForcePlayerSuicide(client);
	}
	else
	{
		Result(false, "a step the test does not know: %s", text);
	}
}

void StartUse(int number, const char[] fn, const char[] expect, const char[] probe, float on, float off)
{
	Use use;
	use.at = GetEngineTime();
	use.person = number;
	strcopy(use.fn, sizeof(use.fn), fn);
	strcopy(use.expect, sizeof(use.expect), expect);
	strcopy(use.probe, sizeof(use.probe), probe);
	use.on = on;
	use.off = off;
	g_uses.PushArray(use);
}

void Press(int client, const char[] fn, bool slot)
{
	if (slot)
	{
		FakeClientCommand(client, "sm_c 1");
		return;
	}
	Action result;
	Call_StartForward(g_hUse);
	Call_PushCell(client);
	Call_PushString("test");
	Call_PushString(fn);
	Call_PushString("Consumable");
	Call_PushString(fn);
	Call_Finish(result);
}

/** The right refusal, not just any: of the last use of this item by this person. */
void Said(int number, const char[] fn, const char[] word)
{
	for (int i = g_uses.Length - 1; i >= 0; i--)
	{
		Use use;
		g_uses.GetArray(i, use);
		if (use.person == number && StrEqual(use.fn, fn))
		{
			Result(StrContains(use.lines, word) != -1, "Person %d uses %s: the plugin says %s", number, fn, word);
			return;
		}
	}
	Result(false, "Person %d never used %s", number, fn);
}

/** Alive on their own open spot. */
void Stand(int number)
{
	int client = Person(number);
	if (!client)
	{
		return;
	}
	if (!IsPlayerAlive(client))
	{
		TF2_RespawnPlayer(client);
	}
	if (g_iSpots > 0)
	{
		TeleportEntity(client, g_vSpot[(number - 1) % g_iSpots], NULL_VECTOR, { 0.0, 0.0, 0.0 });
	}
}

/** RED wins the round, the way the mode ends it. */
void Win()
{
	int master = FindEntityByClassname(-1, "team_control_point_master");
	if (master == -1)
	{
		master = CreateEntityByName("team_control_point_master");
		DispatchSpawn(master);
		AcceptEntityInput(master, "Enable");
	}
	SetVariantInt(2);
	AcceptEntityInput(master, "SetWinner");
}

bool Probe(int number, const char[] probe)
{
	if (StrEqual(probe, "field"))
	{
		int entity = -1;
		char model[PLATFORM_MAX_PATH];
		while ((entity = FindEntityByClassname(entity, "prop_dynamic*")) != -1)
		{
			GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
			if (StrEqual(model, FIELD_MODEL, false))
			{
				return true;
			}
		}
		return false;
	}
	if (StrEqual(probe, "outro"))
	{
		return TitanSlender_Round() == TitanSlender_Outro;
	}
	int client = Person(number);
	if (!client)
	{
		return false;
	}
	if (strncmp(probe, "gravity:", 8) == 0)
	{
		return FloatAbs(GetEntityGravity(client) - StringToFloat(probe[8])) < 0.02;
	}
	if (StrEqual(probe, "in"))
	{
		return IsPlayerAlive(client) && TitanSlender_InRound(client);
	}
	if (StrEqual(probe, "ghost"))
	{
		return SF2_IsClientInGhostMode(client);
	}
	if (StrEqual(probe, "proxy"))
	{
		return SF2_IsClientProxy(client);
	}
	if (StrEqual(probe, "escaped"))
	{
		return SF2_DidClientEscape(client);
	}
	if (StrEqual(probe, "cond:speed"))
	{
		return TF2_IsPlayerInCondition(client, TFCond_HalloweenSpeedBoost);
	}
	if (StrEqual(probe, "cond:ally"))
	{
		return TF2_IsPlayerInCondition(client, TFCond_SpeedBuffAlly);
	}
	if (StrEqual(probe, "head"))
	{
		return GetEntPropFloat(client, Prop_Send, "m_flHeadScale") > 1.5;
	}
	if (StrEqual(probe, "skin"))
	{
		return GetEntProp(client, Prop_Send, "m_nRenderFX") == 6; // a skin hides the body
	}
	if (StrEqual(probe, "cond:stun"))
	{
		return TF2_IsPlayerInCondition(client, TFCond_Dazed);
	}
	if (StrEqual(probe, "cond:heal"))
	{
		return TF2_IsPlayerInCondition(client, TFCond_InHealRadius);
	}
	return false; // "-"
}

/** How somebody is, for the text of a wrong check. */
void Look(int number, char[] out, int maxlen)
{
	int client = Person(number);
	if (!client)
	{
		strcopy(out, maxlen, " (not here)");
		return;
	}
	char model[PLATFORM_MAX_PATH]; // another model than the class's own keeps a skin off
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	FormatEx(out, maxlen, " (alive %d, team %d, gravity %.2f, eliminated %d, ghost %d, proxy %d, escaped %d, class %d, render %d, model '%s')",
		IsPlayerAlive(client), GetClientTeam(client), GetEntityGravity(client), SF2_IsClientEliminated(client), SF2_IsClientInGhostMode(client),
		SF2_IsClientProxy(client), SF2_DidClientEscape(client), TF2_GetPlayerClass(client), GetEntProp(client, Prop_Send, "m_nRenderFX"), model);
}

/** What the stand-in for the website does with the next consumes of an item (the words are in consumables-api.py). */
void Rule(const char[] text)
{
	File file = OpenFile("consumables-api/rules.new", "w");
	if (file == null)
	{
		Result(false, "the rules of the website cannot be written");
		return;
	}
	file.WriteLine("%s", text);
	delete file;
	DeleteFile("consumables-api/rules");
	RenameFile("consumables-api/rules", "consumables-api/rules.new");
}
