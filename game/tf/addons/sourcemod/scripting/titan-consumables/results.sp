// titan-consumables: applying consumes. Since #41 the effect of a client-side
// consumable runs when `store.consume` is queued (Results_ApplyNow); its
// result only settles the local count, or gives the unit back on a refusal.
// Server-side consumables still run from TitanAPI_OnEventResult (`applied`, or
// a `duplicate` this plugin was still waiting for). When an effect cannot be
// delivered the plugin emits `store.consume.undelivered` after the consume
// (refunded once by the server, within 24 h).

/** Run the in-game effect of consume `eventId`. False = not delivered (refund). */
static bool Results_ApplyEffect(int client, const ConsumePending pending, const char[] eventId)
{
	char fn[48];
	strcopy(fn, sizeof(fn), pending.func);
	if (Results_IsServerSide(fn))
	{
		return true; // server-side: the grants are in the result (never refunded)
	}
	int cashSize = CashPack_Size(fn);
	if (cashSize != -1)
	{
		return CashPack_Apply(client, cashSize); // its own window: MvM setup or a running wave
	}
	if (TitanSpell_Index(fn) != -1)
	{
		return Spells_Apply(client, TitanSpell_Index(fn)); // already on (Spells_Use), any time
	}
	if (!Slots_IgnoresRound(fn) && (StrEqual(fn, "Item_Reanimate") || !Gamemode_IsDodgeball()) && !Gamemode_IsRoundActive())
	{
		return false; // the round ended while the consume was in flight
	}
	if (StrEqual(fn, "Item_Reanimate"))
	{
		return Reanimate_Apply(client, pending.target, pending.quality, eventId);
	}
	if (Aoe_IndexOf(fn) != -1)
	{
		return Aoe_Apply(client, fn);
	}
	if (StrEqual(fn, "Item_Saxxy"))
	{
		return Player_Saxxy(client);
	}
	if (StrEqual(fn, "Item_GlowingDust"))
	{
		return Player_GlowingDust(client);
	}
	if (StrEqual(fn, "Item_InflatableHead") || StrEqual(fn, "Item_InflatableHands") || StrEqual(fn, "Item_InflatableTorso"))
	{
		return Player_Inflatable(client, fn);
	}
	if (StrEqual(fn, "Item_TheDesigner"))
	{
		return Designer_Apply(client, eventId); // refunded later when no line comes
	}
	if (StrEqual(fn, "Item_SpaceWarp"))
	{
		return Player_SpaceWarp(client, eventId); // refunded later when a Slender round stops it
	}
	if (StrEqual(fn, "Item_Nuke") || StrEqual(fn, ARMAGEDDON_FUNCTION))
	{
		return World_Nuke(client, StrEqual(fn, ARMAGEDDON_FUNCTION));
	}
	if (StrEqual(fn, "Item_ThanosSnap"))
	{
		return World_ThanosSnap(client);
	}
	if (StrEqual(fn, "Item_MerasmusEgg"))
	{
		return World_MerasmusEgg(client);
	}
	if (StrEqual(fn, "Item_MonoculusEgg"))
	{
		return World_MonoculusEgg(client, eventId); // refunded later when he cannot come
	}
	if (StrEqual(fn, "Item_SkeletonHordeEgg"))
	{
		return World_SkeletonHordeEgg(client);
	}
	if (Luck_Is(fn))
	{
		return Luck_Apply(client, fn);
	}
	if (Spectacle_Is(fn))
	{
		return Spectacle_Apply(client, fn, eventId);
	}
	if (Summon_Is(fn))
	{
		return Summon_Apply(client, fn, eventId);
	}
	if (StrEqual(fn, ZOMBIEEGG_FUNCTION))
	{
		return Zombies_Apply(client);
	}
	if (StrEqual(fn, "Item_EncoreTicket"))
	{
		return Encore_Apply(client);
	}
	if (StrEqual(fn, "Item_MapBallot"))
	{
		return Ballot_Apply(client, pending.choice);
	}
	if (StrEqual(fn, "Item_HorsemannEgg"))
	{
		return Horsemann_Apply(client, eventId); // refunded later when he never gets to fight
	}
	if (StrEqual(fn, "Item_PartyPopper"))
	{
		return Party_Apply(client);
	}
	if (PlayerBoss_Index(fn) != -1)
	{
		return PlayerBoss_Apply(client, fn);
	}
	if (Field_Is(fn))
	{
		return Field_Apply(client, fn, pending.choice, eventId);
	}
	if (StrEqual(fn, "Item_Deflator"))
	{
		return Deflator_Apply(client);
	}
	if (StrEqual(fn, "Item_DudNuke"))
	{
		return World_DudNuke(client);
	}
	if (StrEqual(fn, "Item_WeatherMachine"))
	{
		return Weather_Apply(client, pending.choice);
	}
	if (RoyaleEmote_Is(fn))
	{
		return RoyaleEmote_Apply(client, fn, pending.choice);
	}
	if (StrEqual(fn, "Item_MedalShower") || StrEqual(fn, CRUMPKIN_FUNCTION))
	{
		return StrEqual(fn, CRUMPKIN_FUNCTION) ? Crumpkin_Apply(client) : Medal_Apply(client);
	}
	if (StrEqual(fn, "Item_Pinata"))
	{
		return Pinata_Apply(client);
	}
	if (StrEqual(fn, "Item_TriviaBlitz"))
	{
		return Trivia_Apply(client);
	}
	if (StrEqual(fn, "Item_ChatMegaphone"))
	{
		return Megaphone_Apply(client, eventId); // refunded later when no line comes
	}
	if (StrEqual(fn, "Item_CongaLine"))
	{
		return Conga_Apply(client);
	}
	if (StrEqual(fn, "Item_HotPotato") || StrEqual(fn, SIMON_FUNCTION))
	{
		return StrEqual(fn, SIMON_FUNCTION) ? Simon_Apply(client) : Potato_Apply(client);
	}
	if (StrEqual(fn, BALLOON_FUNCTION))
	{
		return Balloon_Apply(client);
	}
	if (LegendEgg_Slot(fn) != 0)
	{
		return LegendEgg_Apply(client, fn, eventId); // refunded later when its neutral legend never comes
	}
	if (StrEqual(fn, CLASSSWAP_FUNCTION))
	{
		return ClassSwap_Apply(client); // the class changed before the consume (#1700)
	}
	if (StrEqual(fn, WARP_FUNCTION))
	{
		return Warp_Apply(client);
	}
	if (RtdAll_Is(fn))
	{
		return RtdAll_Apply(client, fn);
	}
	if (StrEqual(fn, FINALE_FUNCTION) || StrEqual(fn, FIREWORKS_FUNCTION))
	{
		return StrEqual(fn, FINALE_FUNCTION) ? Finale_Apply(client) : FireworksShow_Apply(client);
	}
	if (Giant_Kind(fn) != -1)
	{
		return Giant_Apply(client, Giant_Kind(fn));
	}
	if (StrEqual(fn, SHOWDOWN_FUNCTION))
	{
		return Showdown_Apply(client, pending.target, eventId);
	}
	if (!Bridge_Apply(client, fn))
	{
		return false;
	}
	Slender_WatchTicket(client, fn, eventId); // #1731: refunded when the ticket did nothing
	Bridge_WatchNextRound(client, fn, eventId); // refunded when the map ends before the next round
	return true;
}

/** Consumables whose grants come from the server: they wait for the result (never refunded). */
bool Results_IsServerSide(const char[] fn)
{
	return StrEqual(fn, "Item_StackOfChests") || StrEqual(fn, "Item_BasketOfEggs") || StrEqual(fn, "Item_QuestAlter")
		|| StrEqual(fn, "Item_GoldenKey") || StrEqual(fn, TOURTICKET_FUNCTION) || StrEqual(fn, GIFTAPULT_FUNCTION) || Results_IsApiOnly(fn);
}

/** Consumes that wait for the server's result: server-side ones, and the Cash Packs, spells and luck.sp items (refundable). */
bool Results_WaitsForResult(const char[] fn)
{
	return Luck_Is(fn) || RoyaleEmote_Is(fn) || Spectacle_Is(fn) || Results_IsServerSide(fn) || StrEqual(fn, ARMAGEDDON_FUNCTION) || Giant_Waits(fn) || CashPack_Size(fn) != -1 || TitanSpell_Index(fn) != -1 || Field_Is(fn) || Summon_Is(fn) || PlayerBoss_Index(fn) != -1 || StrEqual(fn, SHOWDOWN_FUNCTION) || StrEqual(fn, FIREWORKS_FUNCTION);
}

/**
 * Run a client-side consume the moment it is queued (#41). False = it could
 * not be delivered: the refund is queued behind the consume.
 */
bool Results_ApplyNow(int client, const ConsumePending pending, const char[] eventId)
{
	if (!Results_ApplyEffect(client, pending, eventId))
	{
		Results_Undelivered(client, eventId, pending.func);
		return false;
	}
	Results_Hold(client, eventId, pending.func);
	Results_PrintConsumed(client, pending);
	return true;
}

/** "<player> has consumed: <item>": a Reanimator's to its team only, a Dud Nuke's as a Nuke in the Nuke's colour (dud.sp). */
static void Results_PrintConsumed(int client, const ConsumePending pending)
{
	char name[96], quality[24];
	strcopy(name, sizeof(name), pending.name);
	strcopy(quality, sizeof(quality), pending.quality);
	Dud_PublicItem(pending.func, name, sizeof(name), quality, sizeof(quality));
	Cons_PrintItemMessage(client, "consumed", quality, name, StrEqual(pending.func, "Item_Reanimate") ? GetClientTeam(client) : 0);
}

/**
 * Consumables whose whole effect is on the server (#930 batch 2): the Party
 * Pack's server XP boost and the Contract Booster. The plugin only calls them
 * out; it never refunds them.
 */
static bool Results_IsApiOnly(const char[] fn)
{
	return StrEqual(fn, "Item_PartyPack") || StrEqual(fn, "Item_ContractBooster");
}

/** Fill a pending record from the result when this plugin lost it (reload). */
static void Results_FromResult(int client, JSONObject result, ConsumePending pending)
{
	pending.userid = GetClientUserId(client);
	pending.slot = result.GetInt("slot");
	pending.target = 0;
	pending.session[0] = '\0';
	pending.choice[0] = '\0'; // a Map Ballot, Change Class, Weather Machine or Royale Emote lost its pick: refunded
	JSONObject item = view_as<JSONObject>(result.Get("item"));
	item.GetString("itemRef", pending.itemRef, sizeof(pending.itemRef));
	item.GetString("function", pending.func, sizeof(pending.func));
	item.GetString("name", pending.name, sizeof(pending.name));
	item.GetString("quality", pending.quality, sizeof(pending.quality));
	delete item;
}

void Results_OnConsume(const char[] eventId, const char[] steamId64, TitanEventStatus status,
                       const char[] code, JSONObject result)
{
	if (status == TitanEvent_Retry)
	{
		return; // still queued: the final result follows (#804)
	}
	ConsumePending pending;
	bool known = g_Pending.GetArray(eventId, pending, sizeof(pending));
	g_Pending.Remove(eventId);
	if (!known && Keep_IsLeft(eventId))
	{
		return; // used before a restart: Results_RefundLeft gives it back when the player is loaded
	}
	bool applied = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	Keep_OnAnswer(eventId, known && pending.state == CONSUME_APPLIED, applied);
	int client = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (client == 0)
	{
		// Gone: its counts were dropped on disconnect, and an effect that could
		// not run had its refund queued with the consume, while it was here.
		return;
	}
	if (known)
	{
		TitanPerf_Log("c", "api", pending.queuedAt);
		if (GetClientUserId(client) == pending.userid)
		{
			if (applied)
			{
				Slots_Settle(client, pending.itemRef);
			}
			else
			{
				Slots_AddSpent(client, pending.itemRef, -1); // refused: the unit is back in the count
			}
			if (pending.state == CONSUME_WAIT)
			{
				Slots_ClearWait(client);
			}
		}
		if (pending.state != CONSUME_WAIT)
		{
			// The effect ran when it was queued; nothing more on success.
			if (!applied)
			{
				LogMessage("store.consume of %s by %L refused after its effect ran: %s", pending.func, client, code);
				Results_ShowFailure(client, status, code, pending.name, pending.func);
			}
			else if (result != null)
			{
				FailChance_Fizzled(client, result, pending); // asked back on a map change, but it failed: they are told
			}
			return;
		}
	}
	if (status == TitanEvent_Duplicate && !known)
	{
		return; // delivered before a reload
	}
	if (!applied)
	{
		Results_ShowFailure(client, status, code, pending.name, pending.func);
		return;
	}
	if (!known && result != null)
	{
		Results_FromResult(client, result, pending);
	}
	if (result == null || FailChance_Fizzled(client, result, pending))
	{
		return;
	}
	bool serverSide = result.GetBool("serverSide");
	char session[80];
	TitanAPI_GetSessionId(client, session, sizeof(session));
	bool sameSession = pending.session[0] == '\0' || StrEqual(session, pending.session);
	bool delivered = sameSession && FailChance_StillUsable(client, pending.func) && Results_ApplyEffect(client, pending, eventId);
	if (!delivered && !serverSide)
	{
		Results_Undelivered(client, eventId, pending.func);
		return;
	}
	Results_Hold(client, eventId, pending.func);
	Results_PrintConsumed(client, pending);
	if (StrEqual(pending.func, "Item_GoldenKey"))
	{
		Titan_PrintToChat(client, "Golden Key ready: your next chest rolls twice and you keep the better item.");
	}
	if (Results_IsApiOnly(pending.func))
	{
		Results_CallOutApiOnly(client, pending.func);
	}
	if (result.GetBool("questAltered"))
	{
		Titan_PrintToChat(client, "Your contract replace timer has been reset.");
		FakeClientCommandEx(client, "sm_quests");
	}
	JSONArray grants = view_as<JSONArray>(result.Get("grants"));
	if (!Giftapult_Announce(client, pending.func, grants))
	{
		Results_ShowGrants(client, pending.func, grants);
	}
	delete grants;
	Slots_Load(client);
}

/**
 * Code-specific refusals are game rules; the rest are faults #39 tracks.
 * NOT_OWNED is a fault: the cached count said the player had one (stale cache).
 */
static bool Results_IsRuleCode(const char[] code)
{
	return StrEqual(code, "GOLDEN_KEY_ARMED") || StrEqual(code, "PARTY_PACK_ACTIVE")
		|| StrEqual(code, "CONTRACT_NONE") || StrEqual(code, "CONTRACT_PLAYER_JOB") || StrEqual(code, "CONTRACT_BOOST_ACTIVE") || StrEqual(code, "QUEST_REPLACE_READY") || StrEqual(code, "NOT_MVM") || StrEqual(code, "NO_GIFT_RECIPIENT")
		|| StrEqual(code, "SPELL_ACTIVE") || StrEqual(code, "SPELL_REPLACE");
}

static void Results_ShowFailure(int client, TitanEventStatus status, const char[] code, const char[] name, const char[] fn)
{
	static const char statusNames[][] = { "applied", "duplicate", "rejected", "retry", "expired", "offline", "dropped" };
	char what[96];
	Format(what, sizeof(what), "refuse kind=%s reason=server:%s:%s", Results_IsRuleCode(code) ? "rule" : "fault",
		statusNames[view_as<int>(status)], code[0] != '\0' ? code : "-");
	Cons_Log(client, fn, what);
	Spells_OnRefused(client, fn, code); // the spell comes off again
	if (status == TitanEvent_Expired)
	{
		Titan_PrintToChat(client, "Using the consumable timed out. The item was not consumed.");
	}
	else if (status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		Titan_PrintPlain(client, "\x07FF4040The titan.tf service could not be reached, so the item could not be used. The item was not consumed.");
	}
	else if (StrEqual(code, "NOT_OWNED"))
	{
		char many[96];
		Titan_Plural(name[0] != '\0' ? name : "item", many, sizeof(many));
		Titan_PrintPlain(client, "\x07FF4040You do not have any %s.", many);
		TitanAPI_RefreshPlayer(client, "inventory,loadout");
	}
	else if (StrEqual(code, "GOLDEN_KEY_ARMED"))
	{
		Titan_PrintPlain(client, "\x07FF4040You already have a Golden Key waiting for your next chest. The item was not consumed.");
	}
	else if (StrEqual(code, "PARTY_PACK_ACTIVE"))
	{
		Titan_PrintPlain(client, "\x07FF4040A Party Pack is already running on this server. The item was not consumed.");
	}
	else if (StrEqual(code, "CONTRACT_NONE"))
	{
		Titan_PrintPlain(client, "\x07FF4040You have no active contract to boost. The item was not consumed.");
	}
	else if (StrEqual(code, "CONTRACT_PLAYER_JOB"))
	{
		Titan_PrintPlain(client, "\x07FF4040Player-made contracts cannot be boosted. The item was not consumed.");
	}
	else if (StrEqual(code, "CONTRACT_BOOST_ACTIVE"))
	{
		Titan_PrintPlain(client, "\x07FF4040A Contract Booster is already running on your contract. The item was not consumed.");
	}
	else if (StrEqual(code, "QUEST_REPLACE_READY"))
	{
		Titan_PrintPlain(client, "\x07FF4040You can already replace a daily contract. The item was not consumed.");
	}
	else if (StrEqual(code, "NOT_MVM"))
	{
		Titan_PrintPlain(client, "\x07FF4040This item works only on MvM servers. The item was not consumed.");
	}
	else if (StrEqual(code, "DEADLINE") && StrEqual(fn, TOURTICKET_FUNCTION))
	{
		TourTicket_ShowLate(client);
	}
	else if (!Spells_ShowFailure(client, code) && !Giftapult_ShowFailure(client, code))
	{
		Titan_PrintPlain(client, "\x07FF4040This item can't be used right now. The item was not consumed.");
	}
}

/** The actor's view of server-side grants (one line per received item for the actor). */
static void Results_ShowGrants(int client, const char[] fn, JSONArray grants)
{
	char steamId[24], mine[24], name[96], quality[24];
	TitanAPI_GetSteamId64(client, mine, sizeof(mine));
	int others = 0;
	for (int i = 0; i < grants.Length; i++)
	{
		JSONObject granted = view_as<JSONObject>(grants.Get(i));
		granted.GetString("steamId", steamId, sizeof(steamId));
		granted.GetString("name", name, sizeof(name));
		granted.GetString("quality", quality, sizeof(quality));
		delete granted;
		if (StrEqual(steamId, mine))
		{
			if (StrEqual(fn, TOURTICKET_FUNCTION))
			{
				Format(name, sizeof(name), "%s %s", quality, name); // "Rare Chest"
			}
			Cons_PrintItemMessage(client, StrEqual(fn, "Item_StackOfChests") ? "received from a stack of chests"
				: (StrEqual(fn, TOURTICKET_FUNCTION) ? "received from a Tour Ticket" : "received from an egg basket"), quality, name);
		}
		else
		{
			others++;
		}
	}
	if (others > 0)
	{
		char sharerName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, sharerName, sizeof(sharerName));
		Titan_PrintPlainAll("%s shared a %s with %d other player%s!", sharerName,
			StrEqual(fn, "Item_StackOfChests") ? "Stack of Chests" : "Basket of Eggs", others, others == 1 ? "" : "s");
	}
}

/** `store.gift` notice: a stack of chests / basket of eggs of another player gave us an item. */
void Results_OnGift(int client, JSONObject data)
{
	if (data == null || !data.HasKey("item"))
	{
		return;
	}
	char source[32], name[96], quality[24];
	data.GetString("source", source, sizeof(source));
	JSONObject item = view_as<JSONObject>(data.Get("item"));
	item.GetString("name", name, sizeof(name));
	item.GetString("quality", quality, sizeof(quality));
	delete item;
	char color[8], display[128];
	Cons_RarityColor(quality, color, sizeof(color));
	strcopy(display, sizeof(display), name);
	Titan_RemoveHexColors(display, sizeof(display));
	PrintToChat(client, "\x01You have %s: \x07%s%s",
		StrEqual(source, "Item_StackOfChests") ? "received from a stack of chests" : "received from an egg basket", color, display);
}
