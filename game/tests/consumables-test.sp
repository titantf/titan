// Uses the consumables of titan-consumables on bots, for game/tests/consumables.sh. Never on a live server.
//
// The table is in consumables/steps.sp: one text line per step, "<second> <verb> <words>". A use is judged by what the
// plugin logs for it (CTest_OnLog, which the test's copy of the plugin calls), by a probe of the game while the effect
// should be on, and by the same probe once it should be over. The people are the bots "Person 1" to "Person 9".
//
//   use <p> <item> <expect> <probe> <on> <off>             as the Use button of the inventory
//   slot <p> <item> <expect> <probe> <on> <off>            as sm_c 1
//   pick <p> <item> <target p> <choice> <expect> <probe> <on> <off>   as the answer of the item's menu; @2 = Person 2
//   probe <p> <probe> <0|1>                                one look at the game
//   counted <p> <code> <times>                             how often the plugin sent this contract progress for them
//   watch <p> <probe> <seconds>                            only noted: in how many of the server's frames the probe was on
//
// The people stand still: nb_stop ends the thinking of a bot, but it goes on with the keys it held (OnPlayerRunCmd).
//
// expect: use (spent), back (spent and given back), armed, ask (told the chance to fail), failed (the chance took it),
// refused:<code> (by the website), no:<reason> or no (not spent). on and off are seconds after the use, 0 = not looked at.
// Of an item that does nothing the probe must stay off.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#define PEOPLE 9
#define SPOTS 32
#define SETTLE 4.0 // seconds a use is watched at least
#define FRONT 200.0
#define LOOK 0.5 // seconds an effect may take to show: some conditions are given again and again and are off for a moment

enum struct Step
{
	float at;
	char text[160];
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
	int before;     // entities of the probe before the use
	float where[3];
	int cash;
	bool looked;
	bool saw;       // the probe was on when it should be
	bool stayed;    // and still on when it should be over
	char lines[384];
	char state[96]; // of the person when nothing of the effect was there
	bool done;
}

ArrayList g_steps;
ArrayList g_uses;
int g_iNext;
float g_flBase = -1.0;
float g_vSpot[SPOTS][3];
int g_iSpots;
bool g_bMvM;
int g_iBad;
GlobalForward g_hUse;
StringMap g_spent; // "<p> <item>" the plugin says it spent, and gave back
StringMap g_back;
bool g_bHide;      // sentry guns do not see the people
char g_sWatch[48]; // what "watch" looks at
int g_iWatch;      // the person
float g_flWatch;   // until when
int g_iLooks;
int g_iSeen;

public Plugin myinfo = { name = "Consumables test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

#include "consumables/steps.sp"
#include "consumables/people.sp"
#include "consumables/probes.sp"
#include "consumables/verdicts.sp"

public void OnPluginStart()
{
	g_hUse = new GlobalForward("TitanItems_OnItemUse", ET_Hook, Param_Cell, Param_String, Param_String, Param_String, Param_String);
	g_uses = new ArrayList(sizeof(Use));
	g_spent = new StringMap();
	g_back = new StringMap();
	RegServerCmd("ct_start", Command_Start);
	RegServerCmd("ct_people", Command_People);
	HookEvent("player_changename", Event_Rename);
	HookEvent("player_hurt", Event_Hurt);
	CreateTimer(0.1, Timer_Run, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_bMvM = strncmp(map, "mvm_", 4) == 0;
	g_flBase = -1.0;
	LogMessage("CTEST loaded %s", map);
}

/** The people do nothing on their own. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (g_flBase < 0.0 || NumberOf(client) == 0)
	{
		return Plugin_Continue;
	}
	int flags = GetEntityFlags(client);
	if (((flags & FL_NOTARGET) != 0) != g_bHide)
	{
		SetEntityFlags(client, flags ^ FL_NOTARGET);
	}
	buttons = 0;
	impulse = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	return Plugin_Changed;
}

public void OnGameFrame()
{
	if (g_flWatch <= 0.0)
	{
		return;
	}
	float none[3];
	g_iLooks++;
	g_iSeen += Probe(g_iWatch, g_sWatch, 0, none, 0) ? 1 : 0;
	if (GetEngineTime() >= g_flWatch)
	{
		g_flWatch = 0.0;
		LogMessage("CTEST watched Person %d: %s in %d of %d frames", g_iWatch, g_sWatch, g_iSeen, g_iLooks);
	}
}

/** What is left of the ids of a player while the map changes. */
public void OnClientDisconnect(int client)
{
	int number = NumberOf(client);
	if (number > 0)
	{
		int userid = GetClientUserId(client);
		LogMessage("CTEST leaving: Person %d, client %d, userid %d finds client %d", number, client, userid, GetClientOfUserId(userid));
	}
}

public Action Command_Start(int args)
{
	g_bHide = false;
	delete g_steps;
	g_steps = new ArrayList(sizeof(Step));
	g_iNext = 0;
	if (g_bMvM)
	{
		Steps_MvM();
	}
	else
	{
		int area = -1;
		while ((area = FindEntityByClassname(area, "trigger_capture_area")) != -1)
		{
			AcceptEntityInput(area, "Disable"); // nobody wins the round
		}
		Steps_Main();
	}
	FindSpots();
	g_flBase = GetEngineTime();
	LogMessage("CTEST starts: %d steps, %d open spots, round state %d", g_steps.Length, g_iSpots, GameRules_GetProp("m_iRoundState"));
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
	if (g_flBase > 0.0)
	{
		NoteHealth();
	}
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
			use.saw = Probe(use.person, use.probe, use.before, use.where, use.cash);
			use.looked = use.saw || now >= use.at + use.on + LOOK;
			if (use.looked && !use.saw)
			{
				Look(use.person, use.where, use.state, sizeof(use.state));
			}
			g_uses.SetArray(i, use);
		}
		float end = use.on + LOOK > use.off ? use.on + LOOK : use.off;
		if (now >= use.at + (end > SETTLE ? end : SETTLE))
		{
			use.stayed = use.off > 0.0 && Probe(use.person, use.probe, use.before, use.where, use.cash);
			use.done = true;
			g_uses.SetArray(i, use);
			Judge(use);
		}
	}
	return Plugin_Continue;
}

void RunStep(const char[] text)
{
	char part[9][48];
	int count = ExplodeString(text, " ", part, sizeof(part), sizeof(part[]));
	int number = StringToInt(part[1]), client = number > 0 ? Person(number) : 0;
	if (StrEqual(part[0], "use") || StrEqual(part[0], "slot"))
	{
		if (count == 7)
		{
			StartUse(number, part[2], part[3], part[4], StringToFloat(part[5]), StringToFloat(part[6]));
			Press(client, part[2], part[0][0] == 's');
			return;
		}
	}
	else if (StrEqual(part[0], "pick"))
	{
		if (count == 9)
		{
			StartUse(number, part[2], part[5], part[6], StringToFloat(part[7]), StringToFloat(part[8]));
			Pick(client, part[2], StringToInt(part[3]), part[4]);
			return;
		}
	}
	else if (StrEqual(part[0], "probe"))
	{
		float none[3];
		bool wanted = part[3][0] == '1', is = Probe(number, part[2], 0, none, 0);
		char state[96];
		if (is != wanted)
		{
			Look(number, none, state, sizeof(state));
		}
		Result(is == wanted, "Person %d: %s is %s%s", number, part[2], wanted ? "on" : "off", state);
		return;
	}
	else if (StrEqual(part[0], "counted"))
	{
		Counted(number, part[2], StringToInt(part[3]));
		return;
	}
	else if (StrEqual(part[0], "fresh"))
	{
		for (int i = 1; i <= PEOPLE; i++)
		{
			if (number == 0 || i == number)
			{
				Fresh(i);
			}
		}
		return;
	}
	else if (StrEqual(part[0], "front"))
	{
		Front(number, StringToInt(part[2]), StrEqual(part[3], "slope"));
		return;
	}
	else if (StrEqual(part[0], "open")) // onto flat ground with a lot of room above
	{
		Open(number);
		return;
	}
	else if (StrEqual(part[0], "away")) // "away 3 headless_hatman" = as far from him as there is flat ground
	{
		Away(number, part[2]);
		return;
	}
	else if (StrEqual(part[0], "shift"))
	{
		Shift(number);
		return;
	}
	else if (StrEqual(part[0], "hide")) // "hide 1" = no sentry gun shoots at them
	{
		g_bHide = number == 1;
		return;
	}
	else if (StrEqual(part[0], "watch"))
	{
		g_iWatch = number;
		strcopy(g_sWatch, sizeof(g_sWatch), part[2]);
		g_iLooks = 0;
		g_iSeen = 0;
		g_flWatch = GetEngineTime() + StringToFloat(part[3]);
		return;
	}
	else if (StrEqual(part[0], "cmd"))
	{
		ServerCommand("%s", text[4]);
		return;
	}
	else if (StrEqual(part[0], "rule"))
	{
		Rule(text[5]);
		return;
	}
	else if (StrEqual(part[0], "setup")) // "setup 1" = the round is in its setup time
	{
		GameRules_SetProp("m_bInSetup", StringToInt(part[1]));
		return;
	}
	else if (StrEqual(part[0], "remove"))
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, part[1])) != -1)
		{
			RemoveEntity(entity);
		}
		return;
	}
	else if (StrEqual(part[0], "join"))
	{
		Join(number);
		return;
	}
	else if (StrEqual(part[0], "count"))
	{
		Count();
		return;
	}
	else if (client == 0)
	{
		Result(false, "nobody for the step: %s", text);
		return;
	}
	else if (StrEqual(part[0], "kill"))
	{
		ForcePlayerSuicide(client);
		return;
	}
	else if (StrEqual(part[0], "spec"))
	{
		ChangeClientTeam(client, 1);
		return;
	}
	else if (StrEqual(part[0], "kick"))
	{
		KickClient(client);
		return;
	}
	else if (StrEqual(part[0], "tell")) // a command or a chat line of the player
	{
		FakeClientCommand(client, "%s", text[7]);
		return;
	}
	else if (StrEqual(part[0], "hit")) // "hit 6 2" = Person 2 would kill Person 6
	{
		int attacker = Person(StringToInt(part[2]));
		SDKHooks_TakeDamage(client, attacker, attacker, 5000.0, DMG_BULLET, -1, NULL_VECTOR, NULL_VECTOR, false); // the plugins' hooks run too
		return;
	}
	Result(false, "a step the test does not know: %s", text);
}

/** In MvM people are made here, as TF2 gives its own bots to the robots. */
void Join(int number)
{
	char name[16];
	FormatEx(name, sizeof(name), "Person %d", number);
	int client = CreateFakeClient(name);
	if (client < 1)
	{
		Result(false, "%s did not come in", name);
		return;
	}
	ChangeClientTeam(client, 2);
	TF2_SetPlayerClass(client, TFClass_Soldier);
	TF2_RespawnPlayer(client);
}

void StartUse(int number, const char[] fn, const char[] expect, const char[] probe, float on, float off)
{
	Use use;
	bool works = StrEqual(expect, "use") || StrEqual(expect, "armed");
	int client = Person(number);
	if (client && works && !StrEqual(fn, "Item_Reanimate") && !IsPlayerAlive(client))
	{
		LogMessage("CTEST renewed: Person %d was dead before %s", number, fn);
		Fresh(number);
	}
	use.at = GetEngineTime();
	use.person = number;
	strcopy(use.fn, sizeof(use.fn), fn);
	strcopy(use.expect, sizeof(use.expect), expect);
	strcopy(use.probe, sizeof(use.probe), probe);
	use.on = on;
	use.off = off;
	use.before = Entities(probe);
	if (client)
	{
		GetClientAbsOrigin(client, use.where);
		use.cash = GetEntProp(client, Prop_Send, "m_nCurrency");
	}
	g_uses.PushArray(use);
}

void Press(int client, const char[] fn, bool slot)
{
	if (!client)
	{
		return;
	}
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

void Pick(int client, const char[] fn, int target, const char[] choice)
{
	if (!client)
	{
		return;
	}
	char word[48];
	strcopy(word, sizeof(word), choice);
	if (choice[0] == '@')
	{
		int other = Person(StringToInt(choice[1]));
		IntToString(other ? GetClientUserId(other) : 0, word, sizeof(word));
	}
	int aimed = target > 0 ? Person(target) : 0;
	ServerCommand("cons_choice %d %s %d \"%s\"", GetClientUserId(client), fn, aimed ? GetClientUserId(aimed) : 0, word);
	ServerExecute();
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
