#!/bin/bash
# Sourced by demo-cost.sh for the cases items_normal and items_mvm (titantf/titan#3639); never run alone. In place of the
# sessions with SourceTV off and on: one session, in which demo-items.sp shows our items kind by kind, and its demo. The
# game (map, bots, wave) is that of the case normal or mvm.
ITEMS=$CASE CASE=${CASE#items_} RATE=66 # at 16 snapshots a second two changes would come as one
ITEMS_DIR=$ROOT/game/tests/demo-items

report() { python3 "$ITEMS_DIR/demo-items.py" check "$ITEMS" "$LOG" "$OUT/$ITEMS.dem" $WORK/marks.json $WORK/frames.trace | tee "$OUT/report.md"; }

items_plugin() {
	local scripting=$ROOT/game/tf/addons/sourcemod/scripting
	(cd $WORK && $SM/scripting/spcomp64 "$ITEMS_DIR/demo-items.sp" -i"$SM/scripting/include" -i"$scripting/include" -o"$SM/plugins/demo-items.smx") \
		|| die "demo-items.sp does not compile"
}

items_play() { # in a session, when the bots fight: records all the slots
	local i demo=$TF/$ITEMS.dem
	send "tv_record $ITEMS"
	for i in {1..15}; do [[ -s $demo ]] && break; sleep 1; done
	[[ -s $demo ]] || { crashed "when the demo started" && return 1; die "no demo is recorded"; }
	sleep 2
	: >$TRACE/trace || true
	probe 1
	send dc_items
	python3 "$ITEMS_DIR/demo-items.py" watch "$LOG" $WORK/marks.json "$PID" || { probe 0; crashed "in the slots" && return 1; die "the slots did not come to an end"; }
	probe 0
	[[ -z $PROBES ]] || cat $TRACE/trace >$WORK/frames.trace
	sleep 2; send tv_stoprecord; send tv_status; sleep 5
	crashed "when the demo stopped" && return 1
	stop_server
	mv "$demo" "$OUT/$ITEMS.dem"
}

items_run() {
	session 1 on 1 || die "the server crashed"
	say "result"
	report || die "the recording is not as it should be"
	cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"
	chmod -R a+rX "$OUT"
}
