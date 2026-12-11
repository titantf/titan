# Static handle-leak check for SourcePawn sources (game/scripts/leak-check.sh runs it).
# POSIX awk (CI runs mawk): no gensub, no 3-argument match, no \b.
#
# Input: the allow-list first, then `pass=1 <files...> pass=2 <files...>`.
# Pass 1 collects the types of globals per plugin; pass 2 checks every function:
# - a local that gets a new handle (new Panel/Menu/DataPack/KeyValues/ArrayList/StringMap/
#   JSONObject/JSONArray, Create*, FromString, TitanAPI_GetJSON, JSON .Get, Snapshot, Clone,
#   CloneHandle, OpenFile, TR_*Ex) must be deleted, returned, stored or handed off
#   (allow-list `handoff`/`method`/`self`) somewhere after its creation in the function;
# - a `return` inside the variable's scope with no release before it on its path leaks it
#   (a return guarded by `v == null` is fine);
# - a handle created inline (not assigned) must be the argument of a hand-off;
# - every handler of `new Menu(H` / `CreateMenu(H` deletes the menu on MenuAction_End.
# Output: `leak: <path>:<line>: <message>` on stderr; exit 1 when anything was found.

function trim(s) { sub(/^[ \t\n]+/, "", s); sub(/[ \t\n]+$/, "", s); return s }

# Strip comments and string/char contents; the block-comment state carries across lines.
function clean(s,   out, i, n, c, q) {
	out = ""; n = length(s)
	for (i = 1; i <= n; i++) {
		c = substr(s, i, 1)
		if (inblock) { if (c == "*" && substr(s, i + 1, 1) == "/") { inblock = 0; i++ }; continue }
		if (c == "/" && substr(s, i + 1, 1) == "/") break
		if (c == "/" && substr(s, i + 1, 1) == "*") { inblock = 1; i++; continue }
		if (c == "\"" || c == "'") {
			q = c
			for (i++; i <= n; i++) { c = substr(s, i, 1); if (c == "\\") { i++; continue }; if (c == q) break }
			out = out q q; continue
		}
		out = out c
	}
	return out
}

function count(s, ch,   t) { t = s; return gsub(ch, "", t) }
function plugin_of(path,   p) {
	p = path; sub(/^.*\/scripting\//, "", p); sub(/\/.*$/, "", p); sub(/\.sp$/, "", p); return p
}
function vtype(name) {
	if (name in ltype) return ltype[name]
	if ((plug SUBSEP name) in gtype) return gtype[plug SUBSEP name]
	if (("include" SUBSEP name) in gtype) return gtype["include" SUBSEP name]
	return ""
}
function isjson(t) { return t == "JSON" || t == "JSONObject" || t == "JSONArray" }
function report(ln, msg) { printf "leak: %s:%d: %s\n", rel, ln, msg > "/dev/stderr"; bad++ }

# Record `Type name` declarations of s into arr (key prefix pfx); `&name` marks a by-ref param.
function decls(s, pfx, arr,   t, ty, nm, st) {
	t = s
	while (match(t, "(^|[^A-Za-z0-9_.&])" ID "[ \t]+&?" ID "[ \t]*(\\[[^]]*\\][ \t]*)*(=|;|,|\\)|$)")) {
		st = substr(t, 1, RSTART) ~ /static[ \t]*.?$/
		ty = substr(t, RSTART, RLENGTH); t = substr(t, RSTART + RLENGTH)
		sub(/^[^A-Za-z_]/, "", ty)
		nm = ty; sub("^" ID "[ \t]+", "", nm); sub("[^A-Za-z0-9_&].*$", "", nm)
		sub("[ \t].*$", "", ty)
		if (ty ~ /^(return|delete|new|case|else|if|while|for|switch|do|view_as|sizeof|public|static|stock|const|enum|native|forward|typedef|typeset|methodmap|property)$/) continue
		if (nm ~ /^&/) { sub(/^&/, "", nm); refp[nm] = 1 }
		if (st) refp[nm] = 1   # a static local outlives the call, like a global
		arr[pfx nm] = ty
	}
}

# The idx-th argument (1-based) of the call whose "(" ends at position p of s ("" if missing).
function argat(s, p, idx,   i, n, c, d, k, a) {
	n = length(s); d = 0; k = 1; a = ""
	for (i = p + 1; i <= n; i++) {
		c = substr(s, i, 1)
		if (c == "(" || c == "[" || c == "{") d++
		else if (c == ")" || c == "]" || c == "}") { if (d == 0) break; d-- }
		else if (c == "," && d == 0) { if (k == idx) return trim(a); k++; a = ""; continue }
		a = a c
	}
	return k == idx ? trim(a) : ""
}
# After a creator with d open parens: is the result used in a chain (`(x.Get(0)).GetInt`)?
function chained(s, d,   i, n, c) {
	n = length(s)
	for (i = 1; i <= n && d > 0; i++) { c = substr(s, i, 1); if (c == "(") d++; else if (c == ")") d-- }
	return d == 0 && substr(s, i) ~ /^[ \t]*[.][A-Za-z_]/
}
function bare(a) { a = trim(a); while (sub("^view_as<" ID ">[ \t]*\\(", "", a)) sub(/\)[ \t]*$/, "", a); return trim(a) }

# Does text s (from position 1) release handle variable v? (delete, return, store, hand-off)
function releases(s, v,   t, w, rx, c, i, m, recv, ty) {
	w = "([^A-Za-z0-9_.\\[]|$)"
	if (s ~ ("(^|[^A-Za-z0-9_])delete[ \t]+" v w)) return 1
	if (s ~ ("CloseHandle[ \t]*\\([ \t]*" v "[ \t]*\\)")) return 1
	if (s ~ ("(^|[^A-Za-z0-9_])return[ \t]+(view_as<" ID ">[ \t]*\\([ \t]*)?" v w)) return 1
	if (s ~ ("([^=!<>+*/%&|^-]|^)=[ \t]*(view_as<" ID ">[ \t]*\\([ \t]*)?" v "[ \t]*[;),]")) return 1
	for (c in handoff) {
		t = s
		while (match(t, "(^|[^A-Za-z0-9_.])" c "[ \t]*\\(")) {
			m = RSTART + RLENGTH - 1
			if (handoff[c] == "*") { for (i = 1; i <= 12; i++) if (bare(argat(t, m, i)) == v) return 1 }
			else if (bare(argat(t, m, handoff[c])) == v) return 1
			t = substr(t, m + 1)
		}
	}
	t = s
	while (match(t, ID "(\\[[^]]*\\])*[.]" ID "[ \t]*\\(")) {
		m = RSTART + RLENGTH - 1
		recv = substr(t, RSTART, RLENGTH); i = recv
		sub("[.]" ID "[ \t]*\\($", "", recv); sub(/\[.*$/, "", recv)
		sub("^.*[.]", "", i); sub(/[ \t]*\($/, "", i)
		ty = vtype(recv)
		if (recv == v && ((ty SUBSEP i) in selfm)) return 1
		c = ""
		if ((ty SUBSEP i) in method) c = method[ty, i]
		else if (!isjson(ty) && (("*" SUBSEP i) in method)) c = method["*", i]
		if (recv != v && c != "" && bare(argat(t, m, c)) == v) return 1
		t = substr(t, m + 1)
	}
	return 0
}

# The condition says v is null (a return under it leaks nothing). Not with || (`v == null || n == 0`).
function guarded(s, v) {
	if (s ~ /[|][|]/) return 0
	return s ~ (v "[ \t]*==[ \t]*(null|INVALID_HANDLE)") || s ~ ("(null|INVALID_HANDLE)[ \t]*==[ \t]*" v) \
		|| s ~ ("![ \t]*" v "([^A-Za-z0-9_.\\[]|$)") || s ~ ("![ \t]*IsValidHandle[ \t]*\\([ \t]*" v)
}
function nonnull(s, v) {
	return s !~ /[|][|]|&&/ && (s ~ (v "[ \t]*!=[ \t]*(null|INVALID_HANDLE)") || s ~ ("if[ \t]*\\([ \t]*" v "[ \t]*\\)"))
}

function check_var(v, k, rest,   j, r, cur, found, txt, pos, at, g, okret, deep, loop, els) {
	if ((rel SUBSEP uname SUBSEP v) in site) return
	found = releases(rest, v)
	for (j = k + 1; j <= un && !found; j++) found = releases(uc[j], v)
	if (!found) { report(ul[k], v " gets a new handle in " uname " that is never deleted, returned, stored or handed off"); return }
	# Early returns: walk back from each return in v's scope; a release must sit on its path.
	for (r = k; r <= un; r++) {
		if (r > k && ud[r] < ud[k]) break
		if (r > k && uc[r] ~ /(^|[^A-Za-z0-9_])(for|while|do|switch)([^A-Za-z0-9_]|$)/) loop = 1
		txt = (r == k) ? rest : uc[r]
		# `continue`/`break` leave v's iteration too, unless they belong to a loop opened after v
		pos = match(txt, "(^|[^A-Za-z0-9_])return([^A-Za-z0-9_]|$)")
		if (!pos && !loop) pos = match(txt, "(^|[^A-Za-z0-9_])(continue|break)([^A-Za-z0-9_]|$)")
		if (!pos) continue
		at = RSTART   # releases() and guarded() run match() and overwrite RSTART
		if (releases(substr(txt, at), v)) continue
		if (releases(substr(txt, 1, at), v) || guarded(substr(txt, 1, at), v)) continue
		g = (r > k) ? uc[r - 1] : ""
		if (r > k + 1 && trim(uc[r - 1]) == "{") g = g " " uc[r - 2]
		cur = ud[r] + count(substr(txt, 1, at), "{") - count(substr(txt, 1, at), "}")
		for (j = r - 1; j > k; j--) if (ud[j] < cur) { g = g " " uc[j]; if (trim(uc[j]) == "{") g = g " " uc[j - 1]; break }
		if (guarded(g, v)) continue
		okret = 0; deep = 0; els = 0
		for (j = r - 1; j > k && !okret; j--) {
			if (ud[j] > cur) { if (releases(uc[j], v)) deep = 1; continue }
			if (ud[j] < cur) cur = ud[j]
			if (trim(uc[j]) == "{" || trim(uc[j]) == "") continue
			# `if (v != null) { ... delete v; }` releases it on every path
			okret = releases(uc[j], v) || (deep && nonnull(uc[j] " " uc[j - 1], v))
			# `if (..) { delete v; } else if (..) { delete v; } else { delete v; }` too
			if (uc[j] ~ /(^|[^A-Za-z0-9_])else([^A-Za-z0-9_]|$)/) {
				if (uc[j] !~ /(^|[^A-Za-z0-9_])if[ \t]*\(/) els = deep
				else els = els && deep
			} else if (uc[j] ~ /(^|[^A-Za-z0-9_])if[ \t]*\(/) {
				if (els && deep) okret = 1
				els = 0
			} else els = 0
			deep = 0
		}
		if (!okret) report(ul[r], "early exit leaks " v " (created on line " ul[k] ")")
	}
}

function check_unit(   k, s, t, nm, rhs, r2, pre, m, ok, a, callee, p) {
	split("", ltype); split("", refp)
	for (k = 1; k <= un; k++) decls(uc[k], "", ltype)
	for (k = 1; k <= un; k++) {
		s = uc[k]; t = s
		# assignments `name = <creator>`
		while (match(t, ID "[ \t]*=[ \t]*")) {
			pre = substr(t, 1, RSTART - 1); nm = substr(t, RSTART, RLENGTH); rhs = substr(t, RSTART + RLENGTH)
			t = rhs; sub(/[ \t]*=.*$/, "", nm)
			if (rhs ~ /^=/ || pre ~ /[.\]][ \t]*$/ || pre ~ /[.]$/) continue
			r2 = rhs; while (sub("^view_as<" ID ">[ \t]*\\([ \t]*", "", r2)) {}
			# `x = cond ? <creator> : null`
			if (match(r2, /^[^;?]*[?][ \t]*/)) { r2 = substr(r2, RLENGTH + 1); while (sub("^view_as<" ID ">[ \t]*\\([ \t]*", "", r2)) {} }
			ok = (rhs ~ ("^(" CREATE ")") || r2 ~ ("^(" CREATE ")"))
			if (!ok && isjson(vtype(nm)) && r2 ~ ("^" ID "(\\[[^]]*\\])*([.]" ID "(\\[[^]]*\\])*)*[.]Get[ \t]*\\(")) ok = 1
			if (!ok || !(nm in ltype) || (nm in refp)) continue
			if (ltype[nm] ~ /^(int|bool|float|char|any)$/) {
				report(ul[k], "handle created inline in " uname " is never freed (assign it and delete it)"); continue
			}
			check_var(nm, k, rhs)
		}
		# creators that are not assigned or returned: must be a hand-off argument
		t = (k == 1) ? "" : s   # line 1 is the signature (a creator declares itself there)
		a = ""                  # the part of the line before t
		while (match(t, CREATE)) {
			pre = trim(a substr(t, 1, RSTART - 1)); m = substr(t, RSTART, RLENGTH)
			a = a substr(t, 1, RSTART + RLENGTH - 1); t = substr(t, RSTART + RLENGTH)
			p = (m ~ /^view_as</) ? 2 : 1
			while (sub("view_as<" ID ">[ \t]*\\($", "", pre)) { pre = trim(pre); p++ }
			if (chained(t, p)) { report(ul[k], "handle created inline in " uname " is never freed (assign it and delete it)"); continue }
			if (pre ~ /[?:]$/ && pre ~ /[^=!<>]=[^=]/) continue   # `x = cond ? <creator> : null`
			if (pre ~ /[^=!<>]=$/ || pre ~ /^=$/ || pre ~ /(^|[^A-Za-z0-9_])return$/) continue
			callee = ""
			if (match(pre, ID "[ \t]*\\([^()]*$")) { callee = substr(pre, RSTART); sub(/[ \t]*\(.*$/, "", callee) }
			if (callee != "" && (callee in handoff)) continue
			if (callee != "" && (("*" SUBSEP callee) in method)) continue
			if ((rel SUBSEP uname SUBSEP "inline") in site) continue
			report(ul[k], "handle created inline in " uname " is never freed (assign it and delete it)")
		}
		# menu handlers
		t = s
		while (match(t, "(new[ \t]+Menu|CreateMenu)[ \t]*\\([ \t]*" ID)) {
			p = substr(t, RSTART, RLENGTH); t = substr(t, RSTART + RLENGTH)
			sub(/^.*\([ \t]*/, "", p)
			if (!(p in mh_where)) mh_where[p] = rel ":" ul[k]
		}
	}
	if (uname != "") {
		a = ""
		for (k = 1; k <= un; k++) a = a " " uc[k]
		unitseen[uname] = 1
		if (a ~ /MenuAction_End/ && (a ~ /(^|[^A-Za-z0-9_])delete[ \t]+[A-Za-z_]/ || a ~ /CloseHandle[ \t]*\(/)) menu_ok[uname] = 1
		# a handler that ends in `return Other(menu, action, ...)` is as good as Other
		if (match(a, "return[ \t]+" ID "[ \t]*\\([ \t]*" ID "[ \t]*,[ \t]*action")) {
			p = substr(a, RSTART, RLENGTH); sub(/^return[ \t]+/, "", p); sub(/[ \t]*\(.*$/, "", p); mdeleg[uname] = p
		}
	}
}

BEGIN {
	ID = "[A-Za-z_][A-Za-z0-9_]*"
	CREATE = "new[ \t]+(Panel|Menu|DataPack|KeyValues|ArrayList|StringMap|ArrayStack|JSONObject|JSONArray|HTTPRequest|HTTPClient|PrivateForward|Regex|SMCParser)[ \t]*\\(" \
		"|Create(Panel|Menu|DataPack|KeyValues|Array|Trie|Stack)[ \t]*\\(" \
		"|(CompileRegex|SQL_Query|SQL_PrepareQuery|CreateProfiler)[ \t]*\\(" \
		"|(JSONObject|JSONArray)[.]From(String|File)[ \t]*\\(|TitanAPI_Get(Server)?JSON[ \t]*\\(" \
		"|" ID "(\\[[^]]*\\])*([.]" ID "(\\[[^]]*\\])*)*[.](Snapshot|Clone|Keys)[ \t]*\\([ \t]*\\)|CloneHandle[ \t]*\\(|Open(File|Directory)[ \t]*\\(" \
		"|TR_(Trace(Ray|Hull)(Filter)?|ClipRay(Hull)?ToEntity)Ex[ \t]*\\(" \
		"|view_as<(JSONObject|JSONArray|JSON)>[ \t]*\\([ \t]*" ID "(\\[[^]]*\\])*([.]" ID "(\\[[^]]*\\])*)*[.]Get[ \t]*\\("
	bad = 0
}

# allow-list: handoff <callee> <arg|*> / method <Type|*> <Method> / self <Type> <Method> /
# site <path> <function> <var|inline> / handler <MenuHandler> / creator <function returning a new handle>
FILENAME == ALLOW {
	sub(/#.*$/, ""); if (NF == 0) next
	if ($1 == "handoff") handoff[$2] = $3
	else if ($1 == "method") method[$2, $3] = $4
	else if ($1 == "self") selfm[$2, $3] = 1
	else if ($1 == "site") site[$2, $3, $4] = 1
	else if ($1 == "handler") allowh[$2] = 1
	else if ($1 == "creator") extra = extra "|" $2 "[ \t]*\\("
	next
}

FNR == 1 {
	if (!built) { CREATE = CREATE extra; built = 1 }
	inblock = 0; depth = 0; hdr = ""; un = 0; uname = ""
	rel = FILENAME; sub(/^.*\/game\//, "game/", rel); plug = plugin_of(FILENAME)
}

{
	s = clean($0)
	if (s ~ /^[ \t]*#/) s = ""
	o = count(s, "{"); c = count(s, "}")
	before = depth; depth += o - c; if (depth < 0) depth = 0
	if (pass == 1) { if (before == 0) decls(s, plug SUBSEP, gtype); next }
	if (before == 0 && un == 0) {
		hdr = hdr " " s
		if (o == 0) { if (s ~ /[;}]/) hdr = ""; next }
		uname = ""
		if (match(hdr, "(enum[ \t]+struct|methodmap)[ \t]+" ID)) { uname = substr(hdr, RSTART, RLENGTH); sub(/^.*[ \t]/, "", uname) }
		else if (match(hdr, ID "[ \t]*\\(")) { uname = substr(hdr, RSTART, RLENGTH); sub(/[ \t]*\($/, "", uname) }
		un = 1; uc[1] = hdr; ul[1] = FNR; ud[1] = 0; hdr = ""
	} else if (un > 0) {
		un++; uc[un] = s; ul[un] = FNR; ud[un] = before
	}
	if (depth == 0 && un > 0) { check_unit(); un = 0; uname = "" }
}

END {
	for (h in mh_where) {
		p = h; for (i = 0; i < 8 && !(p in menu_ok) && (p in mdeleg); i++) p = mdeleg[p]   # handler delegates to another
		if ((h in allowh) || !(h in unitseen) || (p in menu_ok)) continue
		printf "leak: %s: menu handler %s does not delete the menu on MenuAction_End\n", mh_where[h], h > "/dev/stderr"; bad++
	}
	exit (bad > 0 ? 1 : 0)
}
