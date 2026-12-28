// titan-missions — Team Contracts (docs/game/ARCHITECTURE.md §10.1
// "titan-missions", §13 "quests-law").
//
// ONE system (#1251): one scheduler (sidequest-director.sp), one contract at a
// time, one pair of events (`teamcontracts.start` / `.complete`, contract.sp)
// and one reward rule on the server, by the difficulty of the entry
// (TEAM_CONTRACT_REWARDS), told by the `teamcontracts.rewarded` notice.
//
// The entry "goal" (run.sp), due 40 minutes after the last one ended with at
// least 6 humans:
// one objective ("single": first team to reach the points wins) or 2–3
// objectives ("scoring": each completion adds the objective's score, first
// team to the goal wins). Goals scale with the humans on RED/BLU and only go
// up during the run (MISSION_SCALE, scale.sp). Objectives come from the mission pool
// (GET /api/game/v1/missions/pool, cached), progress from the law engine.
// Contributions are `mission:<runKey>:<team>` counters (audit).
//
// Replaces titan/mission/{function,stock,variable}.sp, the mission branch of
// titan/law/function.sp, the Team Contract part of titan/panel.sp and
// sm_startmission (titan/admin/command.sp).
//
// Modules (titan-missions/*.sp): globals, contract (what every contract
// shares: run key, start and end events, reward text), pool (goal pool
// fetch), run (goal contracts: start, draw, completion, expiry), scale (goals from the humans,
// raises), progress (Titan_OnLaw), slender (#1732: only the players in the round
// play a goal contract in Slender Fortress), panel (the one side-panel block of every
// contract, #1588), hud (start panel, centre text, the goal block), notices (rewards, results),
// helpers (#3340: who helped, dropped out and came back still counts).
//
// The other entries (#865, #670; titan-missions/sidequest-*.sp, docs/game/SIDEQUESTS.md):
// short team contracts ported from Renown (escort the Civilian, protect the
// Engineers, defend a spot, destroy, capture and hold, reach extraction, hold
// the line, crit window, MvM no upgrades round, the MvM giant hunt, money
// magnet and Sentry Buster, #1086 to #1088, revive the Medic #1184, the MvM
// robot nest #1181, and the RED and BLU races of #941: hot zone, crate drop,
// wanted, King's guard, Merasmus' wager, pumpkin harvest, gold rush, duck
// hunt, intel heist and cart race), target elimination and the quiz (#1588)
// and the thirteen quick kinds (#1370), and Titan.TF says for both teams together
// (#1245, #215; also by sm_titansays and the Simon Says item), at random, each with its own weight,
// (titan_sidequests_weights, titan_sidequests_random) or by staff with sm_forcecontract. On PvP every
// one-team kind is a RED and BLU race too and boss quests are co-op (#1274).
// Modules: sidequest-rules (pure, tested; -rules-race for the races,
// -rules-duel for the PvP races of #1274, -quick-rules for the quiz and the
// quick kinds), -weights, -state (settings), -afk (#1957: who may hold a role, -afk-rules pure), -zones (spots, ring),
// -npc (fake clients), -escort (nav path walk), -extract (trip spot), -line
// (the line, crossings), -hud, -last-robots, -bossbar (objective health on TF2's boss bar),
// -crits, -noupgrades, -mvm (robots, waves), -mvm-credits (credit packs),
// -medic (revive marker via titan-revives), -nest and -nest-giant (MvM teleporter), -race
// (two-team races), -duel (#1274 PvP races of the one-team kinds), -hotzone, -crate, -kills (kill races: -kills-pure,
// -wanted, -king, -wager, -pumpkin, -target, -quiz, -quick with -quick-types
// and -quick-words, and -ask, the answer menu), -pickups (shared by the pickup and cart
// races: -goldrush, -ducks, -heist, -cart), -simon (Titan.TF says, -simon-rules pure), -api (events),
// -kinds (feasibility, setup), -kinds-tick (ticks, markers, kills), -director
// (draws, MvM reactions, command), -bots (#1960: TF2's bots help on PvP), -lifecycle (start, end, round hooks).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/utf8>
#include <titan/common/contract-hint>
#include <titan/common/chat>
#include <titan/common/complete>
#include <titan/common/entity>
#include <titan/botwalk>
#include <titan/common/hudnews>
#include <titan/common/model>
#include <titan/common/particle>
#include <sdkhooks>
#include <titan/events/quests-law>
#include <titan/tracking>
#include <titan/lawextra>
#include <titan/modes>
#include <titan/mission-left>
#include <titan/spots>
#include <titan/slender>
#include <titan/weapon-rarity>

#undef REQUIRE_PLUGIN
#include <titan/hud>
#include <titan/revives>
#include <titan/chat>
#include <titan/stafftest>
#include <titan/afk>
#include <titan/legends>
#include <titan/playerboss>

#include "titan-quests-law/shared.sp"
#include "titan-missions/globals.sp"
#include "titan-missions/slender.sp"
#include "titan-missions/contract.sp"
#include "titan-missions/pool.sp"
#include "titan-missions/panel-pure.sp"
#include "titan-missions/panel.sp"
#include "titan-missions/hud.sp"
#include "titan-missions/goal-fit-pure.sp"
#include "titan-missions/goal-fit.sp"
#include "titan-missions/run.sp"
#include "titan-missions/run-staff.sp"
#include "titan-missions/scale.sp"
#include "titan-missions/progress.sp"
#include "titan-missions/notices.sp"
#include "titan-missions/sidequest-rules.sp"
#include "titan-missions/sidequest-weights.sp"
#include "titan-missions/sidequest-defuse-rules.sp"
#include "titan-missions/sidequest-tank-rules.sp"
#include "titan-missions/sidequest-sniper-rules.sp"
#include "titan-missions/sidequest-supply-rules.sp"
#include "titan-missions/sidequest-laststand-rules.sp"
#include "titan-missions/sidequest-fort-rules.sp"
#include "titan-missions/sidequest-rules-race.sp"
#include "titan-missions/sidequest-rules-duel.sp"
#include "titan-missions/sidequest-afk-rules.sp"
#include "titan-missions/sidequest-quick-rules.sp"
#include "titan-missions/sidequest-simon-rules.sp"
#include "titan-missions/sidequest-capture-rules.sp"
#include "titan-missions/sidequest-point-sound-rules.sp"
#include "titan-missions/sidequest-kills-pure.sp"
#include "titan-missions/sidequest-state.sp"
#include "titan-missions/helpers.sp"
#include "titan-missions/sidequest-afk.sp"
#include "titan-missions/sidequest-zones.sp"
#include "titan-missions/sidequest-look.sp"
#include "titan-missions/sidequest-npc.sp"
#include "titan-missions/sidequest-escort.sp"
#include "titan-missions/sidequest-extract.sp"
#include "titan-missions/sidequest-line.sp"
#include "titan-missions/sidequest-hud.sp"
#include "titan-missions/sidequest-last-robots.sp"
#include "titan-missions/sidequest-bossbar.sp"
#include "titan-missions/sidequest-crits.sp"
#include "titan-missions/sidequest-noupgrades.sp"
#include "titan-missions/sidequest-mvm.sp"
#include "titan-missions/sidequest-mvm-credits.sp"
#include "titan-missions/sidequest-defuse.sp"
#include "titan-missions/sidequest-tank-line.sp"
#include "titan-missions/sidequest-tank.sp"
#include "titan-missions/sidequest-sniper.sp"
#include "titan-missions/sidequest-supply.sp"
#include "titan-missions/sidequest-laststand.sp"
#include "titan-missions/sidequest-fort.sp"
#include "titan-missions/sidequest-fort-hits.sp"
#include "titan-missions/sidequest-fort-tick.sp"
#include "titan-missions/sidequest-medic.sp"
#include "titan-missions/sidequest-nest.sp"
#include "titan-missions/sidequest-nest-giant.sp"
#include "titan-missions/sidequest-race.sp"
#include "titan-missions/sidequest-duel.sp"
#include "titan-missions/sidequest-point-sound.sp"
#include "titan-missions/sidequest-duel-tick.sp"
#include "titan-missions/sidequest-hotzone.sp"
#include "titan-missions/sidequest-crate.sp"
#include "titan-missions/sidequest-coop.sp"
#include "titan-missions/sidequest-kills.sp"
#include "titan-missions/sidequest-wanted.sp"
#include "titan-missions/sidequest-king.sp"
#include "titan-missions/sidequest-wager.sp"
#include "titan-missions/sidequest-pumpkin.sp"
#include "titan-missions/sidequest-ask.sp"
#include "titan-missions/sidequest-target.sp"
#include "titan-missions/sidequest-quiz.sp"
#include "titan-missions/sidequest-quick.sp"
#include "titan-missions/sidequest-quick-words.sp"
#include "titan-missions/sidequest-quick-types.sp"
#include "titan-missions/sidequest-simon.sp"
#include "titan-missions/sidequest-pickups.sp"
#include "titan-missions/sidequest-goldrush.sp"
#include "titan-missions/sidequest-ducks.sp"
#include "titan-missions/sidequest-heist.sp"
#include "titan-missions/sidequest-cart.sp"
#include "titan-missions/sidequest-api.sp"
#include "titan-missions/sidequest-kinds.sp"
#include "titan-missions/sidequest-kinds-tick.sp"
#include "titan-missions/sidequest-capture.sp"
#include "titan-missions/sidequest-director.sp"
#include "titan-missions/sidequest-menu.sp"
#include "titan-missions/sidequest-bot-jobs.sp"
#include "titan-missions/sidequest-bots.sp"
#include "titan-missions/sidequest-lifecycle.sp"

public Plugin myinfo =
{
	name = "Titan Missions",
	author = "Titan",
	description = "Team Contracts: periodic team objectives from the law engine (server-rewarded)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	CreateNative("TitanMissions_NoUpgradesRunning", Native_NoUpgradesRunning);
	CreateNative("TitanMissions_BuffBought", Native_BuffBought); // !buffs of titan-mvm
	CreateNative("TitanMissions_ContractRunning", Native_ContractRunning); // the XP meter of titan-seasonal (contract.sp)
	CreateNative("TitanMissions_SimonCanStart", Native_SimonCanStart); // the Simon Says item of titan-consumables (sidequest-simon.sp)
	CreateNative("TitanMissions_SimonStart", Native_SimonStart);
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress"); // sidequest-simon.sp
	TitanSlender_MarkOptional();
	Titan_MarkAotOptional(); // the side the players are on (QL_SingleTeam)
	Titan_MarkMissionLeftOptional(); // goal-fit.sp
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Run_Init();
	Hud_Init();
	SideQuest_Init();
	g_bHud = LibraryExists("titan-hud");
	for (int client = 1; client <= MaxClients; client++)
	{
		Settings_Reset(client);
		if (QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Settings_Load(client);
		}
	}
	if (TitanAPI_GetState() != TitanApi_Starting)
	{
		Pool_Fetch();
	}
}

/** A reload loses the running contract: it is called off, so the website does not show it on (#3336). */
public void OnPluginEnd()
{
	if (Mission_IsActive())
	{
		Titan_PrintPlainAll("TEAM CONTRACT called off: the contracts restarted. It counts as a loss for nobody.");
		Run_Fail("the plugin was unloaded", true);
	}
	SideQuest_Finish(SQ_RESULT_OFF, "the contracts restarted", false);
	SideQuest_OnPluginEnd();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Run_OnMapStart();
	Helpers_OnMapStart();
	Hud_OnMapStart();
	SideQuest_OnMapStart();
}

/** The pool is drawn for this map's gamemode, known only once the configs ran. */
public void OnConfigsExecuted()
{
	Globals_OnConfigsExecuted();
	SideQuest_OnConfigsExecuted();
	if (TitanAPI_GetState() != TitanApi_Starting)
	{
		Pool_Fetch();
	}
}

public void OnMapEnd()
{
	Run_Fail("the map ended", true);
	SideQuest_OnMapEnd();
}

/** Back after a crash or a kick: help in the contract that still runs counts (helpers.sp). */
public void OnClientPostAdminCheck(int client)
{
	Helpers_Restore(client);
}

public void OnClientDisconnect(int client)
{
	Helpers_Keep(client);
	Settings_Reset(client);
	SlenderGoal_Forget(client);
	Titan_GoalReset(client);
	SideQuest_OnClientDisconnect(client);
}

/** The escorted Civilian walks through its own commands (sidequest-escort.sp), and bots that help a contract too (sidequest-bots.sp). Titan.TF says reads what the players do. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_bSqBot[client])
	{
		SideQuestSimon_OnButtons(client, buttons);
		return SideQuestBots_RunCmd(client, buttons, vel, angles);
	}
	return SideQuestEscort_RunCmd(client, buttons, vel, angles);
}

/** Money magnet: credit packs as they drop and go (sidequest-mvm-credits.sp); arrows and the like at a fort. */
public void OnEntityCreated(int entity, const char[] classname)
{
	SideQuestMvM_OnEntityCreated(entity, classname);
	SideQuestFortHits_OnEntityCreated(entity, classname);
}

public void OnEntityDestroyed(int entity)
{
	SideQuestMvM_OnEntityDestroyed(entity);
	SideQuestPumpkin_OnEntityDestroyed(entity); // a harvested pumpkin scores (#1306)
}

/** A typed answer (sidequest-quick.sp); the line still shows in chat. */
public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	SideQuestQuick_OnSay(client, sArgs);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (condition == TFCond_Taunting)
	{
		SideQuestQuick_OnTaunt(client);
	}
}

public void TitanAPI_OnReady()
{
	Pool_Fetch();
}

public void TitanAPI_OnBootstrap()
{
	Pool_OnBootstrap();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Settings_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Settings_Load(client);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "teamcontracts.rewarded"))
	{
		Notices_Rewarded(client, data);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_TEAMCONTRACTS_START) || StrEqual(type, TITAN_EV_TEAMCONTRACTS_COMPLETE))
	{
		Notices_OnResult(type, status, code, result);
	}
}
