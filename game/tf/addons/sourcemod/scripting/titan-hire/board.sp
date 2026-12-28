// titan-hire: the board. `GET /hire` every few seconds while players are here,
// and every answer to an event, end up in Board_StoreJob: one place that keeps
// this server's clock, tells both players what changed and writes the log.

/** Read the board. An answer to an event that comes in between is newer and wins. */
void Board_Poll()
{
	float now = GetEngineTime();
	if (!g_bApi || !TitanNoPay_Is() || !TitanAPI_IsOnline() || (g_Polling && now - g_PollAt < HIRE_POLL_LIMIT))
	{
		return;
	}
	g_Polling = true;
	g_PollAt = now;
	g_PollEpoch = g_Epoch;
	StringMap query = new StringMap();
	TitanAPI_Get("/hire", query, Board_OnLoaded);
	delete query;
}

public void Board_OnLoaded(int httpStatus, JSON body, const char[] error, any data)
{
	g_Polling = false;
	if (httpStatus != 200 || body == null || g_PollEpoch != g_Epoch)
	{
		return;
	}
	JSONObject state = view_as<JSONObject>(body);
	g_FeePercent = state.GetInt("feePercent");
	Board_StoreOffers(state);
	Board_StoreJobs(state);
	g_Loaded = true;
}

static void Board_Text(JSONObject from, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	from.GetString(key, out, maxlen);
	TitanAPI_SanitizeRemoteText(out, maxlen);
}

static void Board_StoreOffers(JSONObject state)
{
	g_OfferCount = 0;
	JSONArray offers = view_as<JSONArray>(state.Get("offers"));
	if (offers == null)
	{
		return;
	}
	char kind[HIRE_WORD_LEN];
	for (int i = 0; i < offers.Length && g_OfferCount < HIRE_OFFERS_MAX; i++)
	{
		JSONObject from = view_as<JSONObject>(offers.Get(i));
		HireOffer offer;
		from.GetString("id", offer.id, sizeof(HireOffer::id));
		from.GetString("steamId", offer.steamId, sizeof(HireOffer::steamId));
		from.GetString("kind", kind, sizeof(kind));
		Board_Text(from, "name", offer.name, sizeof(HireOffer::name));
		Board_Text(from, "note", offer.note, sizeof(HireOffer::note));
		offer.standsAsTarget = StrEqual(kind, "target");
		offer.price = from.GetInt("pricePerMinute");
		offer.minMinutes = from.GetInt("minMinutes");
		offer.maxMinutes = from.GetInt("maxMinutes");
		offer.reputation = from.GetInt("reputation");
		delete from;
		g_Offers[g_OfferCount++] = offer;
	}
	delete offers;
}

static void Board_StoreJobs(JSONObject state)
{
	JSONArray jobs = view_as<JSONArray>(state.Get("jobs"));
	if (jobs == null)
	{
		return;
	}
	bool seen[HIRE_JOBS_MAX];
	int length = jobs.Length;
	for (int i = 0; i < length; i++)
	{
		JSONObject from = view_as<JSONObject>(jobs.Get(i));
		int job = Board_KeepJob(from);
		delete from;
		if (job != -1)
		{
			seen[job] = true;
		}
	}
	delete jobs;
	// Gone from the list: ended on the site, by staff, or its time ran out.
	for (int i = g_JobCount - 1; i >= 0; i--)
	{
		if (!seen[i])
		{
			Board_TellGone(i);
			Board_Drop(i);
		}
	}
}

/** One job out of an event's answer: `{ job }`. True when it was there. */
bool Board_StoreResult(JSONObject result)
{
	if (result == null || !result.HasKey("job"))
	{
		return false;
	}
	JSONObject from = view_as<JSONObject>(result.Get("job"));
	if (from == null)
	{
		return false;
	}
	g_Epoch++;
	int job = Board_KeepJob(from);
	delete from;
	if (job != -1 && !Hire_IsOpen(job) && !Hire_IsAsked(job))
	{
		Board_Drop(job);
	}
	return true;
}

/** Keep a job as the site sent it, tell what changed; its place in g_Jobs, or -1 when it is not kept. */
static int Board_KeepJob(JSONObject from)
{
	HireJob fresh;
	from.GetString("id", fresh.id, sizeof(HireJob::id));
	from.GetString("status", fresh.status, sizeof(HireJob::status));
	from.GetString("askerSteamId", fresh.asker, sizeof(HireJob::asker));
	from.GetString("hirerSteamId", fresh.hirer, sizeof(HireJob::hirer));
	from.GetString("targetSteamId", fresh.target, sizeof(HireJob::target));
	from.GetString("endedWhy", fresh.endedWhy, sizeof(HireJob::endedWhy));
	from.GetString("waitWhy", fresh.sent, sizeof(HireJob::sent));
	Board_Text(from, "hirerName", fresh.hirerName, sizeof(HireJob::hirerName));
	Board_Text(from, "targetName", fresh.targetName, sizeof(HireJob::targetName));
	fresh.minutes = from.GetInt("minutes");
	fresh.price = from.GetInt("pricePerMinute");
	fresh.total = from.GetInt("totalGems");
	fresh.feePercent = from.GetInt("feePercent");
	fresh.fee = from.GetInt("feeGems");
	fresh.paid = from.GetInt("paidGems");
	fresh.refunded = from.GetInt("refundedGems");
	fresh.answerIn = from.GetInt("answerIn");
	fresh.waitIn = from.GetInt("waitIn");
	fresh.at = GetEngineTime();
	int known = from.GetInt("workedSeconds");
	if (fresh.sent[0] == '\0')
	{
		strcopy(fresh.sent, sizeof(HireJob::sent), "run");
	}

	char before[HIRE_WORD_LEN];
	int job = Hire_FindJob(fresh.id);
	if (job == -1)
	{
		bool over = !StrEqual(fresh.status, "asked") && !StrEqual(fresh.status, "waiting")
			&& !StrEqual(fresh.status, "running");
		if (over || g_JobCount >= HIRE_JOBS_MAX)
		{
			return -1;
		}
		// New here, or this server started again: go on from the seconds the site knows. A clock
		// that ran when the server went down waits as after a map change, which is nobody's fault.
		job = g_JobCount++;
		fresh.worked = float(known);
		fresh.sentMinute = known / 60;
		fresh.sentAt = fresh.at;
		strcopy(fresh.state, sizeof(HireJob::state), fresh.sent);
		if (StrEqual(fresh.sent, "run"))
		{
			strcopy(fresh.state, sizeof(HireJob::state), "map");
		}
	}
	else
	{
		strcopy(before, sizeof(before), g_Jobs[job].status);
		// The clock is this server's: only a larger number of the site replaces it.
		fresh.worked = g_Jobs[job].worked > float(known) ? g_Jobs[job].worked : float(known);
		strcopy(fresh.state, sizeof(HireJob::state), g_Jobs[job].state);
		fresh.sentMinute = g_Jobs[job].sentMinute;
		fresh.sentAt = g_Jobs[job].sentAt;
		fresh.inPlaceAt = g_Jobs[job].inPlaceAt;
		if (fresh.at - fresh.sentAt < HIRE_TRUST_SECONDS)
		{
			// Our last report may still be on its way: believe it, not the older answer.
			strcopy(fresh.sent, sizeof(HireJob::sent), g_Jobs[job].sent);
		}
		if (StrEqual(before, "asked") && StrEqual(fresh.status, "waiting"))
		{
			strcopy(fresh.state, sizeof(HireJob::state), "start");
			strcopy(fresh.sent, sizeof(HireJob::sent), "start");
		}
	}
	g_Jobs[job] = fresh;
	if (!StrEqual(before, fresh.status))
	{
		Board_TellStatus(job, before);
	}
	return job;
}

static void Board_Drop(int job)
{
	for (int i = job; i < g_JobCount - 1; i++)
	{
		g_Jobs[i] = g_Jobs[i + 1];
	}
	g_JobCount--;
}

/** Both players of a job who are here now (0 = not here). */
void Board_Players(int job, int &hirer, int &target)
{
	hirer = Hire_FindClient(g_Jobs[job].hirer);
	target = Hire_FindClient(g_Jobs[job].target);
}

static void Board_TellStatus(int job, const char[] before)
{
	int hirer, target;
	Board_Players(job, hirer, target);
	bool askerHires = StrEqual(g_Jobs[job].asker, g_Jobs[job].hirer);
	int asker = askerHires ? hirer : target;
	int answerer = askerHires ? target : hirer;
	char name[HIRE_NAME_LEN];
	if (Hire_IsAsked(job))
	{
		if (answerer != 0)
		{
			Hire_NameOf(job, askerHires, name, sizeof(name));
			Titan_PrintToChat(answerer, "%s%s%s %s for %d minutes, %s%d gems%s in total. Type %s!farmmarket%s to answer.",
				TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT,
				askerHires ? "wants to hire you as a target" : "wants to stand as your target",
				g_Jobs[job].minutes, TITAN_COLOR_GOLD, g_Jobs[job].total, TITAN_COLOR_DEFAULT,
				TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
			if (GetClientMenu(answerer) == MenuSource_None)
			{
				Menu_ShowJob(answerer);
			}
		}
	}
	else if (Hire_IsOpen(job))
	{
		if (StrEqual(before, "asked"))
		{
			LogMessage("[hire] job %s: %d gems held for %d min at %d per minute", g_Jobs[job].id, g_Jobs[job].total,
				g_Jobs[job].minutes, g_Jobs[job].price);
			Board_TellStart(hirer, target, job);
		}
		else if (before[0] == '\0')
		{
			LogMessage("[hire] job %s goes on: %d of %d min worked", g_Jobs[job].id, Hire_Minutes(job), g_Jobs[job].minutes);
		}
	}
	else if (StrEqual(g_Jobs[job].status, "done"))
	{
		Board_TellDone(job, hirer, target);
	}
	else if (StrEqual(g_Jobs[job].status, "declined") && asker != 0)
	{
		Hire_NameOf(job, !askerHires, name, sizeof(name));
		Titan_PrintToChat(asker, "%s%s%s said no. No gems were taken.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	}
}

static void Board_TellStart(int hirer, int target, int job)
{
	if (hirer != 0)
	{
		Titan_PrintToChat(hirer, "The job is on. Titan holds your %s%d gems%s. You pay only for full minutes worked.",
			TITAN_COLOR_GOLD, g_Jobs[job].total, TITAN_COLOR_DEFAULT);
	}
	if (target != 0)
	{
		Titan_PrintToChat(target, "The job is on. You get %s%d gems%s for the full %d minutes. Stay in place, on the other team.",
			TITAN_COLOR_GOLD, Hire_Payout(g_Jobs[job].minutes, g_Jobs[job].price, g_Jobs[job].feePercent),
			TITAN_COLOR_DEFAULT, g_Jobs[job].minutes);
		Clock_Place(job, hirer, target);
	}
}

static void Board_TellDone(int job, int hirer, int target)
{
	int minutes = Hire_Minutes(job);
	LogMessage("[hire] job %s ended (%s): %d of %d min worked, %d gems paid, %d fee, %d back to the hirer",
		g_Jobs[job].id, g_Jobs[job].endedWhy, minutes, g_Jobs[job].minutes, g_Jobs[job].paid, g_Jobs[job].fee,
		g_Jobs[job].refunded);
	if (target != 0)
	{
		Titan_PrintToChat(target, "The job is over after %d %s. You were paid %s%d %s%s.", minutes, minutes == 1 ? "minute" : "minutes",
			TITAN_COLOR_GOOD, g_Jobs[job].paid, g_Jobs[job].paid == 1 ? "gem" : "gems", TITAN_COLOR_DEFAULT);
	}
	if (hirer != 0)
	{
		Titan_PrintToChat(hirer, "The job is over after %d %s. %s%d %s%s came back to you.", minutes, minutes == 1 ? "minute" : "minutes",
			TITAN_COLOR_GOOD, g_Jobs[job].refunded, g_Jobs[job].refunded == 1 ? "gem" : "gems", TITAN_COLOR_DEFAULT);
	}
	Panel_Clear(hirer);
	Panel_Clear(target);
}

static void Board_TellGone(int job)
{
	int hirer, target;
	Board_Players(job, hirer, target);
	if (Hire_IsAsked(job))
	{
		int asker = StrEqual(g_Jobs[job].asker, g_Jobs[job].hirer) ? hirer : target;
		if (asker != 0)
		{
			Titan_PrintToChat(asker, "Your question was not answered with a yes. No gems were taken.");
		}
		return;
	}
	LogMessage("[hire] job %s ended on the site: %d min counted here", g_Jobs[job].id, Hire_Minutes(job));
	for (int i = 0; i < 2; i++)
	{
		int client = i == 0 ? hirer : target;
		if (client != 0)
		{
			Titan_PrintToChat(client, "Your job has ended. Every full minute worked was paid, the rest went back. See %stitan.tf/hire%s.",
				TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
			Panel_Clear(client);
		}
	}
}
