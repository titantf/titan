// titan-api: sync worker (§4.3): the ticks and the server's answers. Sending a batch: sync_batch.sp; retry waits:
// sync_backoff.sp; bootstrap (§7.3): sync_bootstrap.sp; circuit breaker (§4.4): breaker.sp; revs (§7.2): revs.sp.
//
// One batch in flight per lane (lanes_pure.sp): MAIN, and PRESS for what a player just
// did. Ordering is guaranteed per player by the chain (prev_seq).
// Rows are deleted only after the server answered for them, so a crash,
// a timeout or a lost response loses nothing (the server dedupes '<installId>:<seq>').

/* --------------------------------- ticks ----------------------------------- */

void Sync_Tick()
{
	int wall = GetTime();
	// Lost callback watchdog (should never happen with ripext, but never wedge the lane).
	for (int lane = 0; lane < LANES; lane++)
	{
		if (g_bInFlight[lane] && wall - g_iInFlightSince[lane] > g_iInFlightTimeout[lane] + 15)
		{
			g_bInFlight[lane] = false;
			g_iRequestSerial[lane]++;
			Sync_Failure("request watchdog");
		}
	}
	if (g_State == TitanApi_Degraded && !g_bProbing && wall >= g_iCooldownUntil)
	{
		Sync_Probe();
	}
	else if (g_State == TitanApi_Misconfigured && !g_bProbing && wall >= g_iNextMisconfiguredProbe)
	{
		g_iNextMisconfiguredProbe = wall + MISCONFIGURED_PROBE_SECONDS;
		Config_Load();
		if (g_State != TitanApi_Misconfigured || g_sBaseUrl[0] != '\0')
		{
			Sync_Probe();
		}
	}

	Counters_FlushDue();

	bool housekeeping = wall >= g_iNextHousekeeping;
	if (housekeeping || Wait_Any())
	{
		Outbox_ExpireUnsent(); // every second while a player waits: given up on time
	}
	if (housekeeping)
	{
		g_iNextHousekeeping = wall + 10;
		static int s_LastCompact;
		if (wall - s_LastCompact >= 60)
		{
			s_LastCompact = wall;
			Outbox_RefreshCount();
			Outbox_Compact();
			Store_CheckSeqHeadroom();
			Players_EndStaleMapChanges();
		}
	}
	Outbox_CompactStep();

	Sync_TryFlush(false);

	if (g_State != TitanApi_Online)
	{
		return;
	}
	// Only while online: what waits through an outage is spread again at its end (Sync_Success).
	Players_RefreshDue(wall);
	Missing_Tick(wall);
	Revs_Tick(wall);
	if (wall >= g_iNextRevalidate)
	{
		g_iNextRevalidate = wall + REVALIDATE_SECONDS;
		Players_RefreshAllSpread(REVALIDATE_SPREAD);
	}
	if (wall >= g_iNextBootstrap)
	{
		g_iNextBootstrap = Sync_NextBootstrap(wall);
		Sync_FetchBootstrap();
	}
}

/* --------------------------------- answers --------------------------------- */

/** Seconds of the answer's Retry-After header, 0 without one. breaker.sp uses it too. */
int RetryAfterSeconds(HTTPResponse response)
{
	char header[16];
	if (response.GetHeader("Retry-After", header, sizeof(header)))
	{
		int seconds = StringToInt(header);
		return seconds > 0 ? seconds : 0;
	}
	return 0;
}

public void OnBatchResponse(HTTPResponse response, any request, const char[] error)
{
	int lane = request % LANES;
	if (request / LANES != g_iRequestSerial[lane])
	{
		return; // the watchdog gave up on this request; its rows are re-sent and deduplicated
	}
	// Clear the in-flight flag FIRST: a native error below can never wedge the lane (§4.7).
	bool timedOut = GetTime() - g_iInFlightSince[lane] >= g_iInFlightTimeout[lane] - 1;
	g_bInFlight[lane] = false;
	if (error[0] != '\0')
	{
		Sync_BackoffBatch(lane, 0);
		// A hang to the timeout counts more than a refused connection: two in
		// a row open the breaker (~20 s) instead of five (~50 s).
		Sync_Failure(error, timedOut ? BREAKER_TIMEOUT_WEIGHT : 1);
		return;
	}
	int status = view_as<int>(response.Status);
	switch (status)
	{
		case 200:
		{
			JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
			if (data == null)
			{
				Sync_BackoffBatch(lane, 0);
				Sync_Failure("empty batch response");
				return;
			}
			Sync_Success();
			Sync_RecoverMaxBatch();
			Sync_HandleBatch(lane, data);
		}
		case 401, 403:
		{
			Sync_BackoffBatch(lane, 0);
			if (IsAuthFailure(response, status))
			{
				Sync_OnAuthFailure(status);
			}
			else
			{
				Sync_Failure("batch HTTP 403");
			}
		}
		case 409:
		{
			char code[CODE_LEN] = "CONFLICT";
			JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
			if (data != null)
			{
				JSONObject err = view_as<JSONObject>(data.Get("error"));
				if (err != null)
				{
					err.GetString("code", code, sizeof(code));
					delete err;
				}
			}
			Sync_BackoffBatch(lane, 0);
			char reason[96];
			Format(reason, sizeof(reason), "install refused by the server: %s (admin action needed)", code);
			SetApiState(TitanApi_Misconfigured, reason);
			g_iNextMisconfiguredProbe = GetTime() + MISCONFIGURED_PROBE_SECONDS;
		}
		case 413:
		{
			g_iMaxBatch = g_iMaxBatch > 1 ? g_iMaxBatch / 2 : 1;
			g_iBatchOkStreak = 0;
			g_bMaxBatchHalved = true;
			Sync_BackoffBatch(lane, 0);
			LogError("%s batch too large: max batch is now %d events", PLUGIN_TAG, g_iMaxBatch);
		}
		default:
		{
			// 400 (malformed body), 429, 5xx, proxies: back off and count a breaker failure.
			int asked = RetryAfterSeconds(response);
			Sync_BackoffBatch(lane, BatchRetryAfter(status, asked));
			char reason[32];
			Format(reason, sizeof(reason), "batch HTTP %d", status);
			LogMessage("%s %s, asked to wait %d s: sending again soon", PLUGIN_TAG, reason, asked);
			Sync_Failure(reason);
		}
	}
}

/** After MAX_BATCH_RECOVER_AFTER good batches a halved max batch doubles again (up to the cap). */
static void Sync_RecoverMaxBatch()
{
	if (g_iMaxBatch >= g_iMaxBatchCap)
	{
		g_iBatchOkStreak = 0;
		g_bMaxBatchHalved = false;
		return;
	}
	if (++g_iBatchOkStreak >= MAX_BATCH_RECOVER_AFTER)
	{
		g_iBatchOkStreak = 0;
		g_iMaxBatch = g_iMaxBatch * 2 > g_iMaxBatchCap ? g_iMaxBatchCap : g_iMaxBatch * 2;
		LogMessage("%s max batch raised to %d events", PLUGIN_TAG, g_iMaxBatch);
	}
}

static void Sync_HandleBatch(int lane, JSONObject data)
{
	if (data.HasKey("serverTime"))
	{
		Clock_Sync(data.GetInt("serverTime"));
	}
	if (data.HasKey("seqFloor"))
	{
		Store_RaiseSeqFloor(data.GetInt("seqFloor"));
	}
	JSONArray results = view_as<JSONArray>(data.Get("results"));
	ArrayList types = new ArrayList(ByteCountToCells(TYPE_LEN));
	ArrayList steamids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	ArrayList attemptsList = new ArrayList();
	char id[EVENT_ID_LEN], status[16], code[CODE_LEN], type[TYPE_LEN], steamid[STEAMID_LEN], chain[CHAIN_LEN];
	StringMap backedOff = new StringMap();

	// Pass 1: one synchronous SQLite transaction for every outcome.
	Store_Begin();
	int count = results != null ? results.Length : 0;
	for (int i = 0; i < count; i++)
	{
		type[0] = '\0';
		steamid[0] = '\0';
		int attempts = 0;
		JSONObject r = view_as<JSONObject>(results.Get(i));
		if (r == null)
		{
			types.PushString(type);
			steamids.PushString(steamid);
			attemptsList.Push(0);
			continue;
		}
		r.GetString("id", id, sizeof(id));
		EffectiveStatus(r, status, sizeof(status));
		code[0] = '\0';
		if (r.HasKey("code"))
		{
			r.GetString("code", code, sizeof(code));
		}
		int seq = SeqFromEventId(id);
		chain[0] = '\0';
		DBStatement row = Store_Prepare("SELECT type, steamid, attempts, chain FROM outbox WHERE seq = ?");
		if (row != null)
		{
			SQL_BindParamInt(row, 0, seq);
			if (Store_Exec(row) && SQL_FetchRow(row))
			{
				SQL_FetchString(row, 0, type, sizeof(type));
				SQL_FetchString(row, 1, steamid, sizeof(steamid));
				attempts = SQL_FetchInt(row, 2);
				SQL_FetchString(row, 3, chain, sizeof(chain));
			}
			delete row;
		}
		if (seq > 0 && type[0] != '\0')
		{
			if (StrEqual(status, "retry"))
			{
				// One backoff step per chain and batch, however many of its rows retried.
				int retryAfter = r.HasKey("retryAfterMs") ? (r.GetInt("retryAfterMs") + 999) / 1000 : 0;
				if (Sync_IsBenignRetry(code))
				{
					Sync_DeferChain(chain, retryAfter);
				}
				else if (backedOff.SetValue(chain, true, false))
				{
					Sync_BackoffChain(chain, retryAfter);
				}
			}
			else
			{
				Outbox_Ack(seq, status, code);
				if (StrEqual(status, "applied") || StrEqual(status, "duplicate"))
				{
					Sync_ResetChain(chain);
				}
			}
		}
		types.PushString(type);
		steamids.PushString(steamid);
		attemptsList.Push(attempts);
		delete r;
	}
	Store_Commit();
	delete backedOff;
	g_InFlightSeqs[lane].Clear();

	// Pass 2: callbacks and the persistent forward (after the commit).
	for (int i = 0; i < count; i++)
	{
		JSONObject r = view_as<JSONObject>(results.Get(i));
		if (r == null)
		{
			continue;
		}
		types.GetString(i, type, sizeof(type));
		steamids.GetString(i, steamid, sizeof(steamid));
		if (type[0] != '\0')
		{
			r.GetString("id", id, sizeof(id));
			EffectiveStatus(r, status, sizeof(status));
			code[0] = '\0';
			if (r.HasKey("code"))
			{
				r.GetString("code", code, sizeof(code));
			}
			TitanEventStatus st = StatusFromString(status);
			// A waited action keeps its line and gets only its final result: a plugin that took
			// a retry for a failure would let the player pay twice.
			if (st != TitanEvent_Retry
				|| (view_as<int>(attemptsList.Get(i)) > RESULT_RETRY_VISIBLE_AFTER && !Wait_Has(SeqFromEventId(id))))
			{
				JSONObject result = null;
				if (r.HasKey("result") && !r.IsNull("result"))
				{
					result = view_as<JSONObject>(r.Get("result"));
				}
				Results_Dispatch(id, type, steamid, st, code, result);
				delete result;
			}
			if (StrEqual(type, "session.start") && (st == TitanEvent_Applied || st == TitanEvent_Duplicate))
			{
				// The session now exists: fetch the private sections a snapshot
				// requested before it may have answered NOT_PRESENT.
				int client = Players_FindBySteamId(steamid);
				if (client > 0)
				{
					Players_OnSessionApplied(client, id);
				}
			}
		}
		delete r;
	}
	delete results;
	delete types;
	delete steamids;
	delete attemptsList;

	// Hot values, revs, notices, live tuning.
	JSONObject hot = view_as<JSONObject>(data.Get("hot"));
	if (hot != null)
	{
		Sync_TellOtherLane(lane, hot);
		JSONObjectKeys keys = hot.Keys();
		while (keys.ReadKey(steamid, sizeof(steamid)))
		{
			JSONObject values = view_as<JSONObject>(hot.Get(steamid));
			if (values != null)
			{
				Players_ApplyHot(steamid, values);
				delete values;
				Sync_CheckHot(lane, steamid);
			}
		}
		delete keys;
		delete hot;
	}
	JSONObject revs = view_as<JSONObject>(data.Get("revs"));
	if (revs != null)
	{
		Sync_TellOtherLane(lane, revs);
		Revs_ApplyObject(revs);
		delete revs;
	}
	Notices_Dispatch(view_as<JSONArray>(data.Get("notices")));
	JSONObject config = view_as<JSONObject>(data.Get("config"));
	if (config != null)
	{
		Sync_ApplyTuning(config);
		delete config;
	}
	// A batch cut by the size limits leaves rows waiting (next tick); else debounce.
	if (lane == LANE_MAIN && g_bLastBatchFull)
	{
		g_bFlushRequested = true;
	}
	// An immediate row queued while this batch flew: no 1 s tick wait.
	if (g_bUrgent)
	{
		RequestFrame(Frame_Flush);
	}
	else if (g_bPressLane)
	{
		RequestFrame(Frame_FlushPress);
	}
}

/** The players of an answer (`hot` or `revs`): the other lane's batch in flight may have read them before. */
static void Sync_TellOtherLane(int lane, JSONObject players)
{
	int other = LANES - 1 - lane;
	if (!g_bInFlight[other])
	{
		return;
	}
	char steamid[STEAMID_LEN];
	JSONObjectKeys keys = players.Keys();
	while (keys.ReadKey(steamid, sizeof(steamid)))
	{
		g_FreshElsewhere[other].SetValue(steamid, true);
	}
	delete keys;
}

/** Two answers crossed: the hot values just set may be the older ones, so the next tick reads the player again. */
static void Sync_CheckHot(int lane, const char[] steamid)
{
	bool fresh;
	if (!g_FreshElsewhere[lane].GetValue(steamid, fresh))
	{
		return;
	}
	int client = Players_FindBySteamId(steamid);
	if (client > 0)
	{
		g_iRefreshAt[client] = GetTime();
	}
}

void Sync_ApplyTuning(JSONObject config)
{
	if (config.HasKey("flushIntervalMs"))
	{
		int v = config.GetInt("flushIntervalMs") / 1000;
		g_iFlushIntervalSec = v < 1 ? 1 : (v > 60 ? 60 : v);
	}
	if (config.HasKey("counterFlushMs"))
	{
		int v = config.GetInt("counterFlushMs") / 1000;
		g_iCounterFlushSec = v < 10 ? 10 : (v > 30 ? 30 : v);
	}
	if (config.HasKey("maxBatch"))
	{
		// The tuned value is the cap: it lowers the batch at once and raises it
		// again (directly unless a 413 halved it recently, then gradually).
		int v = config.GetInt("maxBatch");
		if (v >= 1 && v <= MAX_BATCH_EVENTS && v != g_iMaxBatchCap)
		{
			g_iMaxBatchCap = v;
			if (g_iMaxBatch > v || !g_bMaxBatchHalved)
			{
				g_iMaxBatch = v;
			}
		}
	}
	bool pressLane = config.HasKey("pressLane") && config.GetBool("pressLane");
	if (pressLane != g_bPressLane)
	{
		g_bPressLane = pressLane;
		LogMessage("%s press lane %s", PLUGIN_TAG, pressLane ? "on: players' own actions go ahead of the rest" : "off");
	}
	if (config.HasKey("revPollMs"))
	{
		int v = config.GetInt("revPollMs") / 1000;
		g_iRevPollSec = v < 5 ? 5 : (v > 120 ? 120 : v);
	}
}
