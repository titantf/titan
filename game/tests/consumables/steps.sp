// consumables-test.sp: the table. "<second> <verb> <words>", see there; the seconds count from ct_start.
//
// Items whose partner plugin (titan-supply, titan-legends, titan-seasonal, titan-effects, RTD) is not loaded in this test
// must refuse and stay unspent; what they do with it is not tested here. Mega Hulk's power is in hulk.sh, the Saxton Hale
// Egg in saxton-mvm.sh, the Halloween spells in spells.sh.

/** Not on this server, by the rules of the mode or without the plugin that brings the item to life. */
static const char s_sNotHere[][] = {
	"PocketRTD", "LuckyRTD", "ChaosRTD", "SameRTD", "NecroSmashAll", "GrandFinale", "RoyalDelivery", "LootRadar", "EmoteEnlarger",
	"SimonSays", "CashMagnet", "MedalShower", "CrumpkinPatch", "Pinata", "MiniMonoculus", "DuckRain", "EncoreTicket", "WeatherMachine",
	"ZombieHordeEgg", "GraveSurprise", "LegendEgg1", "LegendEgg7", "BeLegend1", "RoyaleEmote", "RoyaleEmoteMythic",
	"QueueCutter", "JuggernautDisc", "EntryTicket", "EscapeTicket", "Slender_SpecialRound", "DrTrager", "SSfSS", "EmoteSpray",
	"MvMCashPack", "MvMCashPackLarge", "MvMCashPackHuge", "MvMCashPackJackpot", "MvMTourTicket", "AbyssBreak", "BotSpawner"
};

void Steps_Main()
{
	S("0 cmd nb_stop 1");
	S("1 fresh 0");

	// The six fields, two Anomalies at once, and the sizes.
	S("2.0 use 1 Item_PandorasCamp use cond:heal 3 66");
	S("2.2 use 2 Item_MagicCircle use cond:speed 3 66");
	S("2.4 use 3 Item_BeastSoul use cond:giant 3 66");
	S("2.6 use 4 Item_EternalMidnight use cond:stealth 3 68");
	S("2.8 use 6 Item_Anomaly use gravity 3 64");
	S("4.8 use 7 Item_Anomaly use gravity 3 64");
	S("5.5 use 1 Item_PandorasCamp no:active - 0 0");
	S("25 watch 1 cond:heal 3");
	S("30.5 watch 2 cond:speed 3");
	S("42 watch 4 cond:stealth 3");
	S("7 use 9 Item_MoonBoots no:item_rule - 0 0");
	for (int at = 12; at < 16; at++)
	{
		Both(at, "gravity 1");
	}
	S("8 slot 5 Item_InflatableHead use head:2 1 0");
	S("10 slot 5 Item_InflatableHead no:active - 0 0");
	S("11 use 5 Item_InflatableHands use hands:2 1 0");
	S("12.5 use 5 Item_InflatableHands no:active - 0 0");
	S("12.2 use 9 Item_InflatableTorso ask torso:2 1 0"); // it has a chance to fail
	S("16 rule fizzle Item_InflatableTorso");
	S("16.2 use 9 Item_InflatableTorso failed torso:2 3 0");
	S("21 rule none");
	S("21.2 use 9 Item_InflatableTorso use torso:2 3 0");
	S("14 use 8 Item_GlowingDust use ent:light_dynamic 1 12");
	S("24 tell 8 sm_light");
	S("16 use 1 Item_Saxxy use - 0 0");
	S("18 use 1 Item_Saxxy no:active - 0 0");

	// The next chat line: one comes, one never does.
	S("17 use 2 Item_TheDesigner use - 0 70");
	S("18 use 2 Item_TheDesigner no:active - 0 0");
	S("19 tell 2 say a line for the screen");
	S("20 use 3 Item_ChatMegaphone use - 0 70");
	S("22 tell 3 say a line for the megaphone");
	S("24.5 use 4 Item_ChatMegaphone no:item_rule - 0 0");
	S("26 use 4 Item_TheDesigner back - 0 66");

	// Items that wait for the website, and the rest of a map's small ones.
	S("28 use 1 Item_TeamCriticals use cond:crits 1.5 14");
	S("30 use 2 Item_TeamCriticals no:item_rule - 0 0");
	S("32 use 8 Item_PartyPopper use - 0 0");
	S("34 use 9 Item_PartyPopper no:item_rule - 0 0");
	S("33 use 8 Item_HauntTicket use - 0 0");
	S("35 use 8 Item_HauntTicket no:item_rule - 0 0");
	S("36 pick 8 Item_KillFeedGlow 0 1 use - 0 0");
	S("38 pick 8 Item_KillFeedGlow 0 2 no:item_rule - 0 0");
	S("37 pick 1 Item_BuddyBond 0 @2 use - 0 0");
	S("39 pick 1 Item_BuddyBond 0 @3 no:item_rule - 0 0");
	S("40 pick 1 Item_MapBallot 0 mvm_decoy use nextmap:mvm_decoy 1 0");
	S("41 pick 9 Item_ChangeClass 0 7 use class:7 1 0");
	for (int i = 0; i < sizeof(s_sNotHere); i++)
	{
		char line[96];
		FormatEx(line, sizeof(line), "%.1f use 5 Item_%s no - 0 0", 44.0 + 0.2 * float(i), s_sNotHere[i]);
		S(line);
	}
	S("54 use 1 Item_StackOfChests use - 0 0");
	S("54.1 use 2 Item_BasketOfEggs use - 0 0");
	S("54.2 use 3 Item_QuestAlter use - 0 0");
	S("54.3 use 4 Item_GoldenKey use - 0 0");
	S("54.4 use 5 Item_PartyPack use - 0 0");
	S("54.5 use 6 Item_ContractBooster use - 0 0");
	S("54.6 use 7 Item_Giftapult use - 0 0");
	S("56 use 3 Item_RandomTeleport use away 1 0");
	S("56.9 probe 3 free 1");
	S("57 setup 1");
	S("57.1 use 8 Item_RandomTeleport no:item_rule - 0 0"); // #2459
	S("57.6 setup 0");
	S("58 use 4 Item_StruckByLightning use dead 2 0");
	S("60 rule reject Item_PartyPack PARTY_PACK_ACTIVE");
	S("60.2 use 5 Item_PartyPack refused:PARTY_PACK_ACTIVE - 0 0");
	S("66 rule none");

	Steps_Gear();
	Steps_Dead();
	Steps_World();
}

/** Both Persons 6 and 7. */
static void Both(int at, const char[] probe)
{
	char line[64];
	for (int who = 6; who <= 7; who++)
	{
		FormatEx(line, sizeof(line), "%d probe %d %s", at, who, probe);
		S(line);
	}
}

static void Steps_Gear()
{
	S("74 fresh 0");
	S("76 use 1 Item_MoonBoots use gravity 2 63");
	S("78 use 6 Item_MoonBoots no:item_rule - 0 0");
	S("77 use 2 Item_SpaceWarp use cond:stun 1 9");
	S("78.5 use 2 Item_SpaceWarp no:teleporting - 0 0");
	S("77.8 open 3");
	S("78.2 use 3 Item_Launchpad use name:titan_launchpad 1 63");
	S("80 use 3 Item_Launchpad no:item_rule - 0 0");
	S("79 use 4 Item_Shield use ent:entity_medigun_shield 1 13");
	S("81 use 4 Item_Shield no:item_rule - 0 0");
	S("79.5 use 7 Item_AirDive use cond:swim 1 18");
	S("82 use 7 Item_AirDive no:item_rule - 0 0");
	S("82.5 use 8 Item_SpellCaller use - 0 0");
	S("84 use 8 Item_SpellCaller no:item_rule - 0 0");
	S("84.2 shift 9"); // somewhere else, and back in time
	S("84.5 use 9 Item_TimeController use away 1 0");
	S("88 use 6 Item_Mirror use - 0 0");
	S("89 use 6 Item_Mirror no:item_rule - 0 0");
	S("90 fresh 2");
	S("91 front 6 2");
	S("91.5 hit 6 2"); // who would kill dies
	S("92 probe 2 alive 0");
	S("92 probe 6 alive 1");
	S("100 fresh 0");
	S("101 front 3 7");
	S("101.5 use 3 Item_ChainLightning use - 0 0");
	S("102 probe 7 hurt:100 1");
	S("103 front 4 6");
	S("103.5 use 4 Item_ChainLightning no:item_rule - 0 0");
	S("104 use 4 Item_MeteorShower use ent:tf_spell_meteorshowerspawner 1 7"); // over before 112.5: Person 8's spell of 82.5 casts itself then, and it can be this one
	S("106 use 5 Item_MeteorShower no:item_rule - 0 0");
	S("113.5 fresh 7"); // not Person 8: the hole leaves a disguised Spy alone
	S("114 front 5 7");
	S("114.4 probe 7 hurt:1 0");
	S("114.5 use 5 Item_BlackHole use - 0 0");
	S("119.5 probe 7 hurt:40 1");
	S("120 use 5 Item_BlackHole no:item_rule - 0 0");
	S("122 use 5 Item_CallOfSentry armed - 0 0");
	S("123 use 5 Item_CallOfSentry no:item_rule - 0 0");
	S("127 hide 1"); // it would shoot who is needed below
	S("127.5 kill 5");
	S("131.5 probe 0 ent:obj_sentrygun 1");
	S("194 probe 0 ent:obj_sentrygun 0");
	S("194.5 hide 0");
	S("126 use 2 Item_RiseFromTheDead armed - 0 0");
	S("128.1 kill 2");
	S("131 probe 2 alive 1");
	S("130 use 1 Item_FireworksFinale use - 0 0");
	S("132 use 1 Item_FireworksFinale no:item_rule - 0 0");

	// Sizes, and what one person at a time does. Moon Boots are over at 139.
	S("142 fresh 0");
	S("143 use 1 Item_GiantYourself use scale:2 3 64");
	S("147 use 1 Item_GiantYourself no:item_rule - 0 0");
	S("143.2 use 3 Item_RoyalTitan use scale:1.75 3 50");
	S("143.4 use 6 Item_MegaHulk use scale:2.25 3 0");
	S("146.8 probe 1 free 1"); // on a slope too (#2629)
	S("146.8 probe 3 free 1");
	S("146.8 probe 6 free 1");
	S("149 use 1 Item_RandomTeleport use away 1 0"); // a giant lands further away (#2630)
	S("149.8 probe 1 scale:2 1");
	S("149.9 probe 1 free 1");
	S("148 pick 2 Item_Showdown 6 - no:not_askable - 0 0"); // not against a giant
	S("158 kill 6");
	S("160 fresh 6");
	S("162 probe 6 scale:1 1");
	S("150 use 7 Item_BountyBalloon use name:titan_bounty_balloon 1 50");
	S("152 use 8 Item_BountyBalloon no:item_rule - 0 0");
	S("151 use 7 Item_HotPotato use - 0 0");
	S("153 use 8 Item_HotPotato no:item_rule - 0 0");
	S("154 use 9 Item_CongaLine use cond:taunt 1 0"); // after the line they go on with a taunt they can stop themselves
	S("184.5 tell 9 stop_taunt");
	S("187 watch 9 cond:taunt 1");
	S("156 use 8 Item_CongaLine no:item_rule - 0 0");
	S("155 use 5 Item_TriviaBlitz use - 0 0");
	S("157 use 4 Item_TriviaBlitz no:item_rule - 0 0");
	S("158.5 use 4 Item_Deflator use head:0.5 2 64");
	S("160.5 use 5 Item_Deflator no:item_rule - 0 0");
	S("186 fresh 2");
	S("186.1 fresh 8");
	S("187 pick 2 Item_Showdown 8 - use - 0 0");
	S("191 use 2 Item_AirDive no:item_rule - 0 0"); // nothing else in a fight
	S("193 kill 8");
}

static void Steps_Dead()
{
	static const char dead[][] = { "Nuke", "DudNuke", "ThanosSnap", "MerasmusEgg", "MonoculusEgg", "SkeletonHordeEgg", "GlowingDust", "SpaceWarp" };
	char line[96];
	S("226 fresh 0");
	S("228 kill 2");
	S("228 spec 5");
	for (int i = 0; i < sizeof(dead); i++)
	{
		FormatEx(line, sizeof(line), "%.1f use 2 Item_%s no:dead - 0 0", 228.5 + 0.1 * float(i), dead[i]);
		S(line);
		if (i < sizeof(dead) - 1)
		{
			FormatEx(line, sizeof(line), "%.1f use 5 Item_%s no:dead - 0 0", 228.5 + 0.1 * float(i), dead[i]);
			S(line);
		}
	}
	S("229.5 use 2 Item_PandorasCamp no:dead - 0 0");
	S("229.5 use 2 Item_AirDive no:item_rule - 0 0");
	S("229.6 pick 5 Item_Reanimate 5 Titanium no:spectator - 0 0");
	S("229.7 use 4 Item_Reanimate no:alive - 0 0");

	// The Reanimator: it brings back, and it is given back when something else did, or when they leave.
	S("230 pick 2 Item_Reanimate 2 Titanium use alive 4 0");
	S("230.5 kill 3");
	S("231 pick 3 Item_Reanimate 3 Rare back - 0 20");
	S("235 fresh 3");
	S("236 kill 9");
	S("236.5 pick 9 Item_Reanimate 9 Rare back - 0 20");
	S("239 kick 9");
	S("244 cmd tf_bot_add 1 sniper blue noquota \"Person 9\"");

	// It counts for contracts for who used it (only the dead can), not for who comes back (#5180).
	S("251 kill 2");
	S("251 kill 3");
	S("251.5 pick 2 Item_Reanimate 3 Titanium use - 0 0");
	S("254 probe 3 alive 1");
	S("254 probe 2 alive 0");
	S("254.5 fresh 2");
	S("255 counted 2 reanimate 2"); // with the one on themselves
	S("255 counted 3 reanimate 0");

	// The website is slow, and Person 4 leaves before it answers.
	S("258 rule slow Item_Shield 6");
	S("258.5 use 4 Item_Shield back - 0 24");
	S("260 kick 4");
	S("266 cmd tf_bot_add 1 medic red noquota \"Person 4\"");
	S("267 probe 0 ent:entity_medigun_shield 0");
	S("268 rule reject Item_GiantYourself NOT_OWNED");
	S("268.5 use 3 Item_GiantYourself refused:NOT_OWNED - 0 0"); // it works at once (#41), only the count comes back
	S("271 rule reject Item_AirDive NOT_OWNED");
	S("271.2 use 1 Item_AirDive refused:NOT_OWNED cond:swim 2 0"); // this one waits for the website: no effect
	S("275 rule drop Item_TeamCriticals"); // it books the use, but its answer is lost: the plugin asks again
	S("275.5 use 1 Item_TeamCriticals use - 0 30");
	S("306 rule none");
}

static void Steps_World()
{
	S("308 fresh 0");
	S("310 front 6 1");
	S("310.5 use 6 Item_DudNuke use - 0 0");
	S("312 use 7 Item_Nuke no:cooldown - 0 0");
	S("319 probe 1 alive 1");
	S("320 cmd titan_consumables_nuke_cooldown 1");
	S("321 front 6 1");
	S("321.5 use 6 Item_Nuke use - 0 0");
	S("329 probe 1 alive 0");
	S("336 fresh 0");
	S("337 front 7 2");
	S("337.5 use 7 Item_Armageddon use - 0 0");
	S("346 probe 2 alive 0");
	S("346 probe 3 alive 0"); // the whole map
	S("358 cmd titan_consumables_nuke_cooldown 1800");
	S("360 fresh 0");
	S("362 front 1 6");
	S("362.5 use 1 Item_SkeletonHordeEgg use ent:tf_zombie 2 66");
	S("364 front 6 2");
	S("364.5 use 6 Item_MerasmusEgg use ent:merasmus 2 0");
	S("372 remove merasmus");
	S("376 fresh 0");
	S("378 front 7 3");
	S("378.5 use 7 Item_MonoculusEgg use ent:eyeball_boss 5 0");
	S("388 remove eyeball_boss");
	S("392 fresh 0");
	S("394 use 3 Item_ThanosSnap use dead 2 0");
	S("396 probe 6 alive 0");
	S("400 fresh 0");
	S("402 use 2 Item_ThanosSnap no:snap_used - 0 0");
	S("404 use 5 Item_SpinTheWheel use ent:wheel_of_doom 2 40");

	// The plugin goes while a warp and the Horsemann are on: nothing of them stays.
	S("450 fresh 0");
	S("450 cmd nb_stop 0");
	S("452 front 8 1 slope"); // he rises on a slope too (#2728)
	S("452.5 use 8 Item_HorsemannEgg use ent:headless_hatman 3 0");
	S("458 fresh 0");
	S("458 cmd nb_stop 1"); // a bot who walks may jump just then, and nobody warps from the air
	S("458.3 away 3 headless_hatman"); // nor when he rose next to them and pushed them off the ground
	S("459 use 3 Item_SpaceWarp use cond:stun 1 0");
	S("460.5 cmd sm plugins unload titan-consumables");
	S("462 probe 3 cond:stun 0");
	S("462 probe 0 ent:headless_hatman 0");
	S("465 cmd sm plugins load titan-consumables");

	// Three wait on the player and one on the website when the map changes: all are given back.
	S("475 fresh 0");
	S("477 use 9 Item_KickYourself use - 0 0");
	S("480 use 2 Item_TheDesigner back - 0 40");
	S("480.5 use 3 Item_ChatMegaphone back - 0 40");
	S("481 kill 8");
	S("481.5 pick 8 Item_Reanimate 8 Rare back - 0 40");
	S("484 rule slow Item_RoyalTitan 8");
	S("484.5 use 6 Item_RoyalTitan back - 0 40");
	S("487 cmd changelevel mvm_decoy");
}

void Steps_MvM()
{
	S("0 rule none");
	S("1 join 1");
	S("1 join 2");
	S("12 use 1 Item_MvMCashPack use cash 3 0");
	S("17 use 1 Item_MvMCashPackLarge no:item_rule - 0 0"); // one per wave
	S("19 use 2 Item_MvMTourTicket armed - 0 0");
	S("21 use 2 Item_MvMTourTicket no:item_rule - 0 0");
	S("23 use 2 Item_ThanosSnap no - 0 0");
	S("24 use 1 Item_DudNuke no - 0 0");
	S("25 cmd tf_mvm_jump_to_wave 2");
	S("27 use 2 Item_MvMTourTicket no:item_rule - 0 0"); // still armed after a jump (#4647)
	S("29 kick 2"); // the ticket was never spent
	S("45 count");
}
