// slender-items-test.sp: the table, "<second> <verb> <words>", see there. The seconds count from ct_start.

void Steps(const char[] part)
{
	if (StrEqual(part, "waiting"))
	{
		Steps_Waiting();
	}
	else if (StrEqual(part, "main"))
	{
		Steps_Main();
	}
	else
	{
		Steps_Next();
	}
}

/** The server waits for players: nothing works and nothing is spent (#1731). */
static void Steps_Waiting()
{
	S("0.5 stand 0");
	S("2 use 1 Item_Anomaly no:slender_round_waiting - 0 0");
	S("2.2 use 2 Item_EntryTicket no:slender_round_waiting - 0 0");
	S("2.4 use 3 Item_SpaceWarp no:slender_round_waiting - 0 0");
	S("2.6 slot 4 Item_Anomaly no:slender_round_waiting - 0 0");
}

/** Persons 1, 2, 5, 6 and 8 are in the round, 3, 4 and 7 wait for the next one. */
static void Steps_Main()
{
	S("0 cmd sm_sf2_remove_all_bosses"); // nobody is caught by accident
	S("0.2 role 1 in");
	S("0.2 role 2 in");
	S("0.2 role 5 in");
	S("0.2 role 6 in");
	S("0.2 role 8 in");
	S("0.8 role 3 pool");
	S("0.8 role 4 pool");
	S("0.8 role 7 pool");
	S("2 stand 0");
	Everybody(3, "ghost 0");
	S("3.1 probe 1 in 1");
	S("3.1 probe 2 in 1");
	S("3.1 probe 5 in 1");
	S("3.1 probe 6 in 1");
	S("3.1 probe 8 in 1");
	S("3.1 probe 3 in 0");
	S("3.1 probe 4 in 0");
	S("3.1 probe 7 in 0");

	// Somebody in the pool becomes a ghost while the website has not answered yet (#2742).
	S("3.2 use 4 Item_PandorasCamp ask - 0 0"); // it has a chance to fail, so it waits for the answer
	S("3.6 rule slow Item_PandorasCamp 4");
	S("3.8 use 4 Item_PandorasCamp back - 0 9");
	S("5.8 role 4 ghost");
	S("7 probe 4 ghost 1");
	S("11.8 rule none");
	S("12.9 said 4 Item_PandorasCamp slender_ghost");

	// An Anomaly in the round leaves the ghost in it alone (#2745).
	S("4 role 3 ghost");
	S("4.8 probe 3 ghost 1");
	S("4.8 probe 3 gravity:0.5 1");
	S("5 to 2 1");
	S("5 to 3 1");
	S("5.5 use 1 Item_Anomaly use gravity:0.1 2 0");
	S("8 probe 0 field 1");
	S("8 probe 2 gravity:0.1 1");
	S("8 probe 3 gravity:0.5 1");
	S("8.3 heavy 2"); // a jump, three times: the item looks once in a second, the player must not wait for that
	S("8.4 probe 2 gravity:0.1 1");
	S("8.65 heavy 2");
	S("8.75 probe 2 gravity:0.1 1");
	S("9.1 heavy 2");
	S("9.2 probe 2 gravity:0.1 1");

	// A ghost reaches into the round with none of them (#2742), and keeps what is only for themselves.
	S("9 use 3 Item_Anomaly no:slender_ghost - 0 0");
	S("9.6 use 3 Item_MagicCircle no:slender_ghost - 0 0");
	S("10.2 use 3 Item_GlowingDust no:slender_ghost - 0 0");
	S("10.8 use 3 Item_SpaceWarp no - 0 0"); // or `airborne`, which is asked first
	S("11.4 slot 3 Item_Anomaly no:slender_ghost - 0 0");
	S("12.4 use 3 Item_InflatableHead no:slender_size - 0 0");

	// The mode sets the size of everybody in the round, and of ghosts, back in each tick (#3262). Who waits keeps it.
	S("10 use 2 Item_InflatableTorso no:slender_size - 0 0");
	S("25 use 4 Item_InflatableHead use head 1 0");

	// A proxy looks like one, and not like the skin they wear (#3264).
	S("5.6 probe 7 skin 1");
	S("12 probe 7 skin 0");

	// A proxy keeps the role: taken as one during the charge, and later (#2744).
	S("5.8 use 7 Item_SpaceWarp back cond:stun 0 8");
	S("7.8 role 7 proxy");
	S("12 probe 7 proxy 1");
	S("14.5 use 7 Item_SpaceWarp no:slender_proxy - 0 0");
	S("15.1 use 7 Item_EntryTicket no:slender_proxy - 0 0");
	S("15.7 use 7 Item_EscapeTicket no:slender_proxy - 0 0");
	S("16.3 use 7 Item_MagicCircle use cond:speed 2 0");
	S("19 probe 7 proxy 1");
	S("19 probe 3 proxy 0"); // and nobody else is one
	S("19 probe 4 proxy 0");
	S("19 probe 5 proxy 0");

	// Who waits in the pool can use them, and comes in with an Entry Ticket.
	S("13.2 role 4 pool");
	S("14.5 probe 4 ghost 0");
	S("15 use 4 Item_MagicCircle use cond:speed 2 0");
	S("16 use 4 Item_EscapeTicket no:slender_not_in_round - 0 0");
	S("18 use 4 Item_SpaceWarp use cond:stun 2 8");
	S("27 probe 4 in 0"); // the Space Warp is no way in
	S("28 use 4 Item_EntryTicket use in 2.5 0");
	S("32.5 use 4 Item_EntryTicket no:slender_in_round - 0 0");

	// Caught: half a second until the mode puts them in the pool.
	S("14 kill 5");
	S("14.1 use 5 Item_Anomaly no:dead - 0 0");
	S("14.2 use 5 Item_Reanimate no:slender_reanimator - 0 0"); // #2743
	S("14.3 use 5 Item_SpaceWarp no:dead - 0 0");
	S("15.5 probe 5 in 0");
	S("16.5 use 5 Item_EntryTicket use in 2.5 0");

	// Out through the exit, before and during the charge of a Space Warp (#2744).
	S("15.2 use 6 Item_EscapeTicket use escaped 1.5 0");
	S("20 use 6 Item_SpaceWarp no:slender_escaped - 0 0");
	S("20.6 use 6 Item_EntryTicket no:slender_escaped - 0 0");
	S("21.2 use 6 Item_EscapeTicket no:slender_escaped - 0 0");
	S("22 use 6 Item_GlowingDust use - 0 0");
	S("20 use 8 Item_SpaceWarp back cond:stun 0 8");
	S("22 role 8 escape");
	S("23 probe 8 escaped 1");

	// The boss has them: the Space Warp stops, and the kill comes when the camera ends, at 49.8 (#3261).
	S("41 probe 4 in 1");
	S("42 use 4 Item_SpaceWarp back cond:stun 0 8");
	S("45.9 role 4 deathcam");
	S("47.8 use 4 Item_Anomaly no:slender_deathcam - 0 0");
	S("52 probe 4 in 0");

	// The mode only looks at this buff for the speed of who is in the round (#3263).
	S("22 use 5 Item_MagicCircle use cond:ally 2 0");

	// In the round both work as everywhere.
	S("26 stand 2");
	S("27 use 2 Item_SpaceWarp use cond:stun 2 8");
	S("36 probe 2 in 1");
	S("40 use 2 Item_PandorasCamp ask - 0 0");
	S("41 use 5 Item_PandorasCamp ask - 0 0");
	S("54 use 2 Item_PandorasCamp use cond:heal 3 0");

	// The Anomaly of second 5.5 is over after a minute.
	S("69 probe 0 field 0");
	Everybody(69, "gravity:0.1 0");
	S("69.5 probe 3 gravity:0.5 1");
	S("72 use 3 Item_EntryTicket use in 2.5 0"); // as a ghost
	S("76 stand 2");
	S("76.5 use 2 Item_Anomaly use gravity:0.1 2 0"); // still on when the round ends

	// The round ends before the website answers, and nothing works until the next one.
	S("78 rule slow Item_PandorasCamp 4");
	S("78.2 use 5 Item_PandorasCamp back - 0 9");
	S("80 win");
	S("81 use 3 Item_MagicCircle no:slender_round_outro - 0 0");
	S("81.6 use 3 Item_EntryTicket no:slender_round_outro - 0 0");
	S("82.2 slot 1 Item_Anomaly no:slender_round_outro - 0 0");
	S("87.6 said 5 Item_PandorasCamp slender_round_outro");
	S("87.8 rule none");
}

/** Nothing of the round before is left. */
static void Steps_Next()
{
	S("0 cmd sm_sf2_remove_all_bosses"); // the boss of the new round
	S("0.5 probe 0 field 0");
	Everybody(1, "gravity:0.1 0");
	Everybody(1, "ghost 0");
	Everybody(1, "escaped 0");
	Everybody(1, "proxy 0");
	S("2 probe 7 skin 1"); // the role is over, the skin is back
	S("1.2 role 2 in");
	S("2.5 stand 2");
	S("4 use 2 Item_Anomaly use gravity:0.1 2 0"); // the one of the last round does not count as active
	// Somebody of the round is AFK and goes to spectator without a death: with the last one the round is over.
	// The others in the round are bots for a moment: in its first minute the ticket waits (#6317).
	S("12 cmd ct_only 2");
	S("12.5 use 2 Item_EscapeTicket no:slender_alone - 0 0");
	S("13.5 cmd ct_only 0");
	S("14 cmd sf2_ignore_round_win_conditions 0");
	for (int who = 1; who <= PEOPLE; who++)
	{
		if (who != 2)
		{
			char line[32];
			FormatEx(line, sizeof(line), "15 role %d away", who);
			S(line);
		}
	}
	S("16 use 2 Item_EscapeTicket no:slender_last_no_exit - 0 0"); // the map has no exit
	S("16.5 probe 0 outro 0");
	S("17 role 2 away");
	S("18.5 probe 0 outro 1");
	S("21 count");
}

static void Everybody(int at, const char[] probe)
{
	char line[64];
	for (int who = 1; who <= PEOPLE; who++)
	{
		FormatEx(line, sizeof(line), "%d probe %d %s", at, who, probe);
		S(line);
	}
}
