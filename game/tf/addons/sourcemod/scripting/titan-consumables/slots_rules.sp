// titan-consumables: the per-item rules behind the slot gate (Slots_CheckUsable
// in slots.sp): items whose delivering plugin is missing, the game modes each
// item is meant for, and the own checks of the #930 and #935 batch items and
// the MvM items (#1074, #295), the Giftapult (#276) and the Grand Finale (#1382).

#include <titan/rtd_idle>

/**
 * Usable outside a running round, in every mode: the MvM Cash Packs and Tour Ticket (their own check replaces the
 * gate), the spells, the Fireworks Show (#1979), and the items that only give something to the account (#4748).
 */
bool Slots_IgnoresRound(const char[] fn)
{
	return CashPack_Size(fn) != -1 || StrEqual(fn, TOURTICKET_FUNCTION) || TitanSpell_Index(fn) != -1 || StrEqual(fn, FIREWORKS_FUNCTION)
		|| Results_IsServerSide(fn);
}

/** May a dead player pick this item in the !c panel? Its own check has the last word. */
bool Slots_WorksDead(const char[] fn)
{
	return StrEqual(fn, "Item_Reanimate") || Slender_WorksDead(fn) || CashPack_Size(fn) != -1 || StrEqual(fn, "Item_EncoreTicket")
		|| StrEqual(fn, FIREWORKS_FUNCTION) || StrEqual(fn, FINALE_FUNCTION) || RtdAll_Is(fn) || Results_IsServerSide(fn);
}

/** An item of this player waits for the server's answer (#804 pending lock). */
bool Slots_IsWaiting(int client)
{
	return g_flWaitUntil[client] > GetEngineTime();
}

/** The item belongs to this game mode but the plugin that delivers it is not loaded. */
bool Slots_BridgeMissing(const char[] fn)
{
	if (StrEqual(fn, "Item_Saxxy") || TitanSpell_Index(fn) != -1)
	{
		return !g_bAttrib; // tf2attributes delivers it
	}
	if (StrEqual(fn, "Item_TheDesigner"))
	{
		return !g_bChat; // titan-chat delivers it
	}
	// An unset titan_consumables_ssfss_command means the item is not offered on this
	// server (a rule refusal by Slots_ModeAllows), not a missing plugin.
	char command[64];
	if (!Bridge_Command(fn, command, sizeof(command)) || Bridge_Available(fn))
	{
		return false;
	}
	if (StrEqual(fn, "Item_Slender_SpecialRound") || StrEqual(fn, "Item_DrTrager")
		|| StrEqual(fn, "Item_EscapeTicket") || StrEqual(fn, "Item_EntryTicket"))
	{
		return Gamemode_IsSF2();
	}
	if (StrEqual(fn, "Item_QueueCutter"))
	{
		return Gamemode_IsVSH() || Gamemode_IsFF2();
	}
	if (StrEqual(fn, "Item_JuggernautDisc"))
	{
		return Gamemode_IsDodgeball();
	}
	return StrEqual(fn, "Item_SSfSS") || StrEqual(fn, "Item_PocketRTD") || StrEqual(fn, LUCKYRTD_FUNCTION);
}

/** The refusals of the #930 and #935 batches (each prints why; the item is not spent). */
bool Slots_CheckBatch(int client, const char[] fn)
{
	if (Showdown_Fighting(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot use items during a Showdown. The item was not consumed.");
		return false;
	}
	if (PlayerBoss_Index(fn) != -1)
	{
		return PlayerBoss_CheckUsable(client, fn);
	}
	if (PlayerBoss_IsOn(client))
	{
		Cons_Refuse(client, fn, false, "playerboss", "You cannot use other items while you are a boss. The item was not consumed.");
		return false;
	}
	if (!Slender_CheckPlayer(client, fn))
	{
		return false; // #2742, #2743, #2744: a ghost, a proxy, escaped, or nobody a respawn helps
	}
	if (!Player_CheckUsable(client, fn))
	{
		return false; // dead, in spectator, or already on
	}
	if (StrEqual(fn, SHOWDOWN_FUNCTION))
	{
		return Showdown_CheckUsable(client);
	}
	if (Luck_Is(fn))
	{
		return Luck_CheckUsable(client, fn);
	}
	if (Spectacle_Is(fn))
	{
		return Spectacle_CheckUsable(client, fn);
	}
	if (StrEqual(fn, "Item_EncoreTicket"))
	{
		return Encore_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_MapBallot"))
	{
		return Ballot_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_HorsemannEgg"))
	{
		return Horsemann_CheckUsable(client);
	}
	if (StrEqual(fn, ZOMBIEEGG_FUNCTION))
	{
		return Zombies_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_PartyPopper"))
	{
		return Party_CheckUsable(client);
	}
	if (Field_Is(fn))
	{
		return Field_CheckUsable(client, fn);
	}
	if (Summon_Is(fn))
	{
		return Summon_CheckUsable(client, fn);
	}
	if (StrEqual(fn, "Item_Deflator"))
	{
		return Deflator_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_WeatherMachine"))
	{
		return Weather_CheckUsable(client);
	}
	if (RoyaleEmote_Is(fn))
	{
		return RoyaleEmote_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_MedalShower"))
	{
		return Medal_CheckUsable(client);
	}
	if (StrEqual(fn, CRUMPKIN_FUNCTION))
	{
		return Crumpkin_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_Pinata"))
	{
		return Pinata_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_TriviaBlitz"))
	{
		return Trivia_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_ChatMegaphone"))
	{
		return Megaphone_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_CongaLine"))
	{
		return Conga_CheckUsable(client);
	}
	if (StrEqual(fn, "Item_HotPotato"))
	{
		return Potato_CheckUsable(client);
	}
	if (StrEqual(fn, SIMON_FUNCTION))
	{
		return Simon_CheckUsable(client);
	}
	if (StrEqual(fn, BALLOON_FUNCTION))
	{
		return Balloon_CheckUsable(client);
	}
	int cashSize = CashPack_Size(fn);
	if (cashSize != -1)
	{
		return CashPack_CheckUsable(client, cashSize);
	}
	if (StrEqual(fn, TOURTICKET_FUNCTION))
	{
		return TourTicket_CheckUsable(client);
	}
	if (LegendEgg_Slot(fn) != 0)
	{
		return LegendEgg_CheckUsable(client, fn); // #1075: titan-legends' rules
	}
	if (StrEqual(fn, CLASSSWAP_FUNCTION))
	{
		return ClassSwap_CheckUsable(client);
	}
	if (StrEqual(fn, WARP_FUNCTION))
	{
		return Warp_CheckUsable(client);
	}
	if (RtdAll_Is(fn))
	{
		return RtdAll_CheckUsable(client, fn); // shared server cooldown, RTD perks present
	}
	if (StrEqual(fn, FINALE_FUNCTION))
	{
		return Finale_CheckUsable(client); // #1382: once per map, not in setup or between MvM waves
	}
	if (StrEqual(fn, FIREWORKS_FUNCTION))
	{
		return FireworksShow_CheckUsable(client); // #1979: no other show, no wait, open sky, room for it
	}
	if (Giant_Kind(fn) != -1)
	{
		return Giant_CheckUsable(client, Giant_Kind(fn)); // #1340, #286
	}
	if (StrEqual(fn, ARMAGEDDON_FUNCTION))
	{
		return Armageddon_CheckUsable(client); // #267: the Nuke's cooldown is checked before
	}
	if (StrEqual(fn, GIFTAPULT_FUNCTION))
	{
		return Giftapult_CheckUsable(client); // #276: someone else must be here to catch it
	}
	int spell = TitanSpell_Index(fn);
	if (spell != -1)
	{
		return Spells_CheckUsable(client, spell); // #1681: the holiday, the class, not on already
	}
	if (StrEqual(fn, SLENDER_ENTRY) || StrEqual(fn, SLENDER_ESCAPE))
	{
		return Slender_CheckTicket(client, fn); // #1731: who waits may enter, who is in the round may escape
	}
	if (!Bridge_CheckNextRound(client, fn))
	{
		return false; // #2603: a player already set it for the next Slender round
	}
	// Item_DudNuke: the shared nuke cooldown is checked above. Item_PartyPack and
	// Item_ContractBooster are refused by the server (Results_ShowFailure).
	return true;
}

/** Items that ask first: opens the menu (the consume follows the pick) and returns true. */
bool Slots_OpenChoice(int client, int slot, const char[] fn)
{
	if (StrEqual(fn, "Item_Reanimate"))
	{
		Reanimate_ChooseTarget(client, slot);
	}
	else if (StrEqual(fn, "Item_MapBallot"))
	{
		Ballot_Choose(client, slot);
	}
	else if (NextDeath_Kind(fn) != -1)
	{
		NextDeath_Arm(client, slot, NextDeath_Kind(fn)); // #268, #284, #1252: consumed at the next death
	}
	else if (StrEqual(fn, CLASSSWAP_FUNCTION))
	{
		ClassSwap_Choose(client, slot); // #271: the class first, then the consume
	}
	else if (StrEqual(fn, SHOWDOWN_FUNCTION))
	{
		Showdown_Choose(client, slot); // #274: the opponent has to accept first
	}
	else if (StrEqual(fn, BUDDY_FUNCTION))
	{
		Buddy_Choose(client, slot); // #935: which teammate
	}
	else if (StrEqual(fn, KILLGLOW_FUNCTION))
	{
		KillGlow_Choose(client, slot); // #935: which look
	}
	else if (StrEqual(fn, "Item_WeatherMachine"))
	{
		Weather_Choose(client, slot); // #1299: which weather
	}
	else if (RoyaleEmote_Is(fn))
	{
		RoyaleEmote_Choose(client, slot, fn); // #287: which effect
	}
	else if (TitanSpell_Index(fn) != -1)
	{
		Spells_Use(client, slot, TitanSpell_Index(fn)); // #1681: asks when it replaces another spell
	}
	else
	{
		return false;
	}
	return true;
}

/** Per-item game mode rules of the legacy dispatcher (and items this server can deliver). */
bool Slots_ModeAllows(const char[] fn)
{
	if (Gamemode_RespawnChangesSide(fn))
	{
		return false; // #3734: Super Zombie Fortress makes a survivor who respawns a zombie
	}
	if (Gamemode_BowlingStops(fn))
	{
		return false; // #3900: the pins are bots, and whoever bowls would get the ones that fall
	}
	if (StrEqual(fn, "Item_Slender_SpecialRound") || StrEqual(fn, "Item_DrTrager")
		|| StrEqual(fn, "Item_EscapeTicket") || StrEqual(fn, "Item_EntryTicket"))
	{
		return Gamemode_IsSF2() && Bridge_Available(fn);
	}
	if (StrEqual(fn, "Item_QueueCutter"))
	{
		return (Gamemode_IsVSH() || Gamemode_IsFF2()) && Bridge_Available(fn);
	}
	if (StrEqual(fn, "Item_JuggernautDisc"))
	{
		return Gamemode_IsDodgeball() && Bridge_Available(fn);
	}
	if (StrEqual(fn, "Item_Nuke") || StrEqual(fn, ARMAGEDDON_FUNCTION) || StrEqual(fn, "Item_MerasmusEgg") || StrEqual(fn, "Item_MonoculusEgg")
		|| StrEqual(fn, "Item_SkeletonHordeEgg"))
	{
		return Gamemode_IsNormalMode() || Gamemode_IsMvM();
	}
	if (Luck_Is(fn))
	{
		return Luck_ModeAllows(fn); // #292, #293, #278, #269
	}
	if (Spectacle_Is(fn))
	{
		return Spectacle_ModeAllows(fn); // #291, #285, #281, #275
	}
	if (RoyaleEmote_Is(fn))
	{
		return RoyaleEmote_ModeAllows(); // #287
	}
	if (StrEqual(fn, "Item_ThanosSnap"))
	{
		return Gamemode_IsNormalMode() && !Gamemode_IsMvM();
	}
	if (LegendEgg_Slot(fn) != 0)
	{
		return true; // #1075, #1125: LegendEgg_CheckUsable refuses other modes with the mode's name in chat
	}
	if (PlayerBoss_Index(fn) != -1)
	{
		return PlayerBoss_ModeAllows(); // #1229
	}
	if (Field_Is(fn))
	{
		return Field_ModeAllows(fn); // #289, #277, #268, #284
	}
	if (Summon_Is(fn))
	{
		return Summon_ModeAllows(fn); // #288, #283
	}
	if (StrEqual(fn, "Item_MapBallot") || StrEqual(fn, "Item_HorsemannEgg") || StrEqual(fn, "Item_PartyPopper")
		|| StrEqual(fn, "Item_Deflator") || StrEqual(fn, "Item_DudNuke") || StrEqual(fn, "Item_WeatherMachine")
		|| StrEqual(fn, "Item_TriviaBlitz")
		|| StrEqual(fn, "Item_PartyPack") || StrEqual(fn, "Item_ContractBooster") || StrEqual(fn, "Item_MedalShower")
		|| StrEqual(fn, "Item_CongaLine")
		|| StrEqual(fn, "Item_Pinata") || StrEqual(fn, "Item_ChatMegaphone") || StrEqual(fn, "Item_HotPotato")
		|| StrEqual(fn, BALLOON_FUNCTION)
		|| StrEqual(fn, GIFTAPULT_FUNCTION) || StrEqual(fn, SIMON_FUNCTION) || StrEqual(fn, CRUMPKIN_FUNCTION))
	{
		// shared-cheat rules (#930, #935, #276, #1245, #891): not in MvM, Attack on Teufort or Dodgeball
		return Gamemode_SharedCheatRules();
	}
	if (StrEqual(fn, CLASSSWAP_FUNCTION) || StrEqual(fn, WARP_FUNCTION) || Giant_Kind(fn) != -1 || StrEqual(fn, ZOMBIEEGG_FUNCTION))
	{
		// #271, #1340, #286, #887: normal servers and MvM; not in boss modes, Prop Hunt, Deathrun, SF2 or Dodgeball
		return Gamemode_IsNormalMode() && !Gamemode_IsDodgeball();
	}
	if (RtdAll_Is(fn) || StrEqual(fn, FINALE_FUNCTION))
	{
		// servers that run RTD (sm_forcertd), but not on the Idle server: a perk on everyone reaches the AFK players (#1816)
		return RtdAll_Available() && !TitanRtdIdle_Is();
	}
	if (StrEqual(fn, "Item_SSfSS") || StrEqual(fn, "Item_PocketRTD"))
	{
		return Bridge_Available(fn);
	}
	if (StrEqual(fn, "Item_AbyssBreak"))
	{
		return Gamemode_IsMvM(); // it stuns robots only
	}
	if (StrEqual(fn, "Item_Saxxy"))
	{
		return g_bAttrib;
	}
	if (StrEqual(fn, "Item_TheDesigner"))
	{
		return g_bChat;
	}
	return Results_IsKnownFunction(fn);
}
