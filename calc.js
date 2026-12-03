// Pacely の計算の部分（画面から分けている）。
// 時刻はすべて Date.now() のミリ秒。関数は「今」(now) を引数で受け取り、自分では時計を読まない（試験で時間を決められるように）。
// 練習中の状態は pacely:run の形のオブジェクト（下の newRun）。状態を変える関数は、渡したオブジェクトをその場で書き換えて返す。
"use strict";

(function (root) {
  var RUN_VERSION = 1;
  var DATA_VERSION = 1;

  var GREEN_LIMIT = 5;          // 差（四捨五入した秒）が -5〜+5 なら緑
  var DOUBLE_TAP_MS = 400;      // これより短い間の2回目のタップは数えない
  var AWAY_MS = 30 * 1000;      // これより長く画面から離れていたら、どうするかを聞く
  var JUMP_MS = 12 * 3600 * 1000; // 画面に出ている間に、時計がこれより大きく進んだら止める
  var SMALL_BACK_MS = 3000;     // 時計の戻りがこれより小さければ（自動の時刻合わせなど）、止めずにずらすだけ

  // ---------- 練習の状態（pacely:run） ----------

  // pages: その版の目標（手で直した値を入れたもの）を写したもの [{label, title, sec}]
  // from: 始めるページ（pages の何番目か、0から）
  function newRun(ver, rev, pages, from) {
    return {
      version: RUN_VERSION,
      ver: ver,
      rev: rev,
      pages: pages.map(function (p) { return { label: p.label, title: p.title, sec: p.sec }; }),
      from: from || 0,
      startedAt: null,   // 「画面をタップで開始」の最初のタップの時刻。null は開始の画面
      marks: [],         // 区切りのタップのときの経過時間（止めていた時間を除いたミリ秒）
      pauses: [],        // 止めていた時間 [{s, e}]（終わったものだけ）
      pausedAt: null,    // 止めている最中なら、止めた時刻
      away: null,        // 離れていたときの選択を待っている間 {s: 最後に画面に出ていた時刻, e: 気づいた時刻}
      lastSeen: null,    // 最後に画面に出ていた時刻
      result: null       // 練習が終わったあと、残すかを選ぶまでの結果（buildResult の形）
    };
  }

  function start(run, now) {
    if (run.startedAt == null) {
      run.startedAt = now;
      run.lastSeen = now;
    }
    return run;
  }

  function pausedMs(run, now) {
    var t = 0;
    for (var k = 0; k < run.pauses.length; k++) t += run.pauses[k].e - run.pauses[k].s;
    if (run.pausedAt != null) t += now - run.pausedAt;
    return t;
  }

  // 止めていた時間を除いた経過ミリ秒
  function elapsed(run, now) {
    if (run.startedAt == null) return 0;
    return Math.max(0, now - run.startedAt - pausedMs(run, now));
  }

  function currentIndex(run) { return run.from + run.marks.length; }
  function lastIndex(run) { return run.pages.length - 1; }

  function targetMs(run, i) { return run.pages[i].sec * 1000; }

  // 画面に出す数をまとめて出す
  function state(run, now) {
    var el = elapsed(run, now);
    var idx = Math.min(currentIndex(run), lastIndex(run));
    var lastMark = run.marks.length ? run.marks[run.marks.length - 1] : 0;
    var pageEl = Math.max(0, el - lastMark);
    var doneTarget = 0;
    for (var i = run.from; i < idx; i++) doneTarget += targetMs(run, i);
    var pageTarget = targetMs(run, idx);
    var targetEl = doneTarget + Math.min(pageEl, pageTarget);
    return {
      elapsed: el,                    // 経過
      target: targetEl,               // 経過に対する目標（「経過 2:15 / 目標 2:12」の目標）
      diff: (el - targetEl) / 1000,   // ここまでの差（秒、小数）。いちばん大きく出す数
      index: idx,                     // 今のページ（pages の何番目か）
      count: idx + 1,                 // 「6 / 27 枚目」の 6（表紙も1枚と数える）
      total: run.pages.length,        // 「6 / 27 枚目」の 27
      pageElapsed: pageEl,            // このページの経過
      pageTarget: pageTarget,         // このページの目標
      pageDiff: (pageEl - pageTarget) / 1000, // このページの差（秒、小数）
      paused: run.pausedAt != null,
      isLast: idx === lastIndex(run)
    };
  }

  // ---------- 色と表示 ----------

  // 0.5 は0から遠いほうへ丸める（+5.5 → +6、−5.5 → −6）
  function roundSec(x) {
    var r = Math.round(Math.abs(x));
    return x < 0 ? -r : r;
  }

  // 色は四捨五入したあとの整数で決める（表示が「+5秒」なのに赤、を防ぐ）
  function colorOf(diffSec) {
    var r = roundSec(diffSec);
    if (r > GREEN_LIMIT) return "red";
    if (r < -GREEN_LIMIT) return "blue";
    return "green";
  }

  // 色の横に出す言葉（色だけに頼らないため）
  function wordOf(diffSec) {
    var c = colorOf(diffSec);
    return c === "red" ? "遅れ" : c === "blue" ? "早い" : "";
  }

  var MINUS = "−"; // 「−」の字（ハイフンではない）

  // 「+12秒」「+1分15秒」「−3秒」「±0秒」
  function formatDiff(diffSec) {
    var r = roundSec(diffSec);
    if (r === 0) return "±0秒";
    var sign = r > 0 ? "+" : MINUS;
    var a = Math.abs(r);
    if (a < 60) return sign + a + "秒";
    var m = Math.floor(a / 60), s = a % 60;
    return sign + m + "分" + (s ? s + "秒" : "");
  }

  // ミリ秒を「2:15」に（秒は切り捨て）。1時間を超えても分で数える
  function formatClock(ms) {
    var t = Math.floor(Math.max(0, ms) / 1000);
    var m = Math.floor(t / 60), s = t % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  // 秒を「9:30」に（目標の合計など）
  function formatSec(sec) { return formatClock(sec * 1000); }

  // ---------- 操作 ----------

  // 画面のタップ（次のページへ）。返す値:
  //   "ignore" … 何もしない（開始前・一時停止中・離れていたときの選択中・終わったあと・すばやい2回目）
  //   "next"   … 次のページへ進んだ
  //   "finish" … 最後のページが終わった（run.result に結果が入る）
  function tap(run, now) {
    if (run.startedAt == null || run.pausedAt != null || run.away || run.result) return "ignore";
    var el = elapsed(run, now);
    var prev = run.marks.length ? run.marks[run.marks.length - 1] : 0;
    if (el - prev < DOUBLE_TAP_MS) return "ignore";
    run.marks.push(el);
    run.lastSeen = now;
    if (run.from + run.marks.length > lastIndex(run)) {
      run.result = buildResult(run);
      return "finish";
    }
    return "next";
  }

  // 「1つ戻す」: 最後の区切りを消す。戻したら true（始めたページでは何もせず false）
  function undo(run) {
    if (!run.marks.length || run.result) return false;
    run.marks.pop();
    return true;
  }

  // 結果の画面の「戻って続ける」: 最後の区切りを取り消して練習に戻る
  function resumeFromResult(run) {
    if (!run.result) return false;
    run.result = null;
    if (run.marks.length) run.marks.pop();
    return true;
  }

  function pause(run, now) {
    if (run.startedAt != null && run.pausedAt == null && !run.result) run.pausedAt = now;
    return run;
  }

  function resume(run, now) {
    if (run.pausedAt != null && !run.away) {
      run.pauses.push({ s: run.pausedAt, e: now });
      run.pausedAt = null;
      run.lastSeen = now;
    }
    return run;
  }

  // 「やめる」: 測り終えたページだけで結果を作る。1ページも測り終えていなければ null（残すかを聞かない）
  function quit(run) {
    run.result = buildResult(run);
    return run.result;
  }

  // ---------- 結果（pacely:data の runs[] に入れる形。id は画面の側で付ける） ----------

  function round1(x) { return Math.round(x * 10) / 10; }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function localStamp(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      "T" + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  function buildResult(run) {
    if (!run.marks.length || run.startedAt == null) return null;
    var pages = [], total = 0, targetTotal = 0, prev = 0;
    for (var k = 0; k < run.marks.length; k++) {
      var i = run.from + k;
      var sec = round1((run.marks[k] - prev) / 1000);
      prev = run.marks[k];
      pages.push({ i: i, sec: sec, target: run.pages[i].sec });
      total += sec;
      targetTotal += run.pages[i].sec;
    }
    var to = run.from + run.marks.length - 1;
    return {
      ver: run.ver,
      rev: run.rev,
      at: localStamp(run.startedAt),
      kind: run.from === 0 && to === lastIndex(run) ? "full" : "part",
      from: run.from,
      to: to,
      pages: pages,
      total: round1(total),
      targetTotal: targetTotal
    };
  }

  // この練習で遅れたページの上位（差を四捨五入して +1秒以上のもの）
  function slowInResult(result, n) {
    if (!result) return [];
    return result.pages
      .map(function (p) { return { i: p.i, diff: p.sec - p.target }; })
      .filter(function (p) { return roundSec(p.diff) >= 1; })
      .sort(function (a, b) { return b.diff - a.diff || a.i - b.i; })
      .slice(0, n || 3);
  }

  // いつも遅れるページ: その版の練習（通しも一部も）で、ページごとの「時間 − 目標」の平均。
  // 平均が +1秒より小さいものは出さない。遅れが大きい順に n 個
  function slowPages(runs, ver, n) {
    var sum = {}, cnt = {};
    runs.forEach(function (r) {
      if (r.ver !== ver) return;
      r.pages.forEach(function (p) {
        sum[p.i] = (sum[p.i] || 0) + (p.sec - p.target);
        cnt[p.i] = (cnt[p.i] || 0) + 1;
      });
    });
    return Object.keys(sum)
      .map(function (k) { return { i: +k, avg: sum[k] / cnt[k], n: cnt[k] }; })
      .filter(function (p) { return p.avg >= 1; })
      .sort(function (a, b) { return b.avg - a.avg || a.i - b.i; })
      .slice(0, n || 3);
  }

  // ---------- 離れていたとき・時計の守り ----------

  // 時刻の並び（startedAt・pauses・pausedAt・away・lastSeen）をまとめてずらす。経過時間は変わらない
  function shift(run, delta) {
    if (run.startedAt != null) run.startedAt += delta;
    run.pauses.forEach(function (p) { p.s += delta; p.e += delta; });
    if (run.pausedAt != null) run.pausedAt += delta;
    if (run.away) { run.away.s += delta; run.away.e += delta; }
    if (run.lastSeen != null) run.lastSeen += delta;
  }

  // 時計が戻ったときの守り: 戻った分だけ時刻の並びをずらす。3秒以上戻ったときは一時停止にして true
  // （少しの戻りは自動の時刻合わせなので、止めずに続ける）
  function guardBack(run, now) {
    if (run.lastSeen != null && now < run.lastSeen) {
      var big = run.lastSeen - now >= SMALL_BACK_MS;
      shift(run, now - run.lastSeen);
      if (big) pause(run, now);
      run.lastSeen = now;
      return big;
    }
    return false;
  }

  function measuring(run) { return run.startedAt != null && !run.result; }

  // 1秒ごとの描き直しのときに呼ぶ。返す値: null（何もなし）・"clockBack"・"clockJump"（どちらも一時停止にした）
  function onTick(run, now) {
    if (!measuring(run)) return null;
    if (guardBack(run, now)) return "clockBack";
    if (run.away) return null;
    if (now - run.lastSeen > JUMP_MS) {
      // 大きく飛んだ分は数えない（飛ぶ前の時刻に止めたことにする）
      shift(run, now - run.lastSeen);
      pause(run, now);
      run.lastSeen = now;
      return "clockJump";
    }
    run.lastSeen = now;
    return null;
  }

  // 画面が隠れるときに呼ぶ
  function onHide(run, now) {
    if (measuring(run) && !run.away && (run.lastSeen == null || now >= run.lastSeen)) run.lastSeen = now;
    return run;
  }

  // 開き直したとき・画面に戻ったときに呼ぶ。返す値:
  //   null        … そのまま続ける
  //   "clockBack" … 時計が戻っていたので一時停止にした
  //   "away"      … 30秒より長く離れていた。選ぶまで止めておく（run.away に離れていた間が入る）
  // 一時停止中・開始の画面・結果の画面のときは聞かない
  function onShow(run, now) {
    if (!measuring(run)) return null;
    if (run.away) return "away"; // 選ぶ前にまた閉じた
    if (guardBack(run, now)) return "clockBack";
    if (run.pausedAt == null && now - run.lastSeen > AWAY_MS) {
      run.away = { s: run.lastSeen, e: now };
      run.pausedAt = now;
      return "away";
    }
    run.lastSeen = now;
    return null;
  }

  // 離れていたときの選択。choice:
  //   "continue" … 離れていた間も数える（選んでいた間は数えない）
  //   "pause"    … 離れていた分を止めていた時間にする
  //   "quit"     … やめる（測り終えたページだけで結果を作る。離れていた分は数えない）
  function resolveAway(run, choice, now) {
    if (!run.away) return run;
    if (choice === "continue") {
      run.pauses.push({ s: run.pausedAt, e: now });
    } else {
      run.pauses.push({ s: run.away.s, e: now });
    }
    run.pausedAt = null;
    run.away = null;
    run.lastSeen = now;
    if (choice === "quit") quit(run);
    return run;
  }

  // 離れていた長さ（ミリ秒）。「1:20 離れていました」に使う
  function awayMs(run) { return run.away ? run.away.e - run.away.s : 0; }

  // ---------- 保存したものの読み込みと移し替え ----------

  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function isNumOrNull(x) { return x === null || isNum(x); }

  function validPages(pages) {
    return Array.isArray(pages) && pages.length > 0 && pages.every(function (p) {
      return p && typeof p.label === "string" && typeof p.title === "string" && isNum(p.sec) && p.sec >= 0;
    });
  }

  // pacely:run の文字列を読む。返す値:
  //   { run }            … 読めた（なければ run: null）
  //   { error: "newer" } … 自分より新しい形。使わず、上書きもしない
  //   { error: "broken" }… 壊れている
  function loadRun(text) {
    if (text == null) return { run: null };
    var o;
    try { o = JSON.parse(text); } catch (e) { return { error: "broken" }; }
    if (!o || typeof o !== "object") return { error: "broken" };
    if (isNum(o.version) && o.version > RUN_VERSION) return { error: "newer" };
    var run = migrateRun(o);
    return run ? { run: run } : { error: "broken" };
  }

  // 古い形を今の形にする（今は version 1 だけ）。形が合わなければ null
  function migrateRun(o) {
    if (o.version !== 1) return null;
    if (typeof o.ver !== "string" || !isNum(o.rev) || !validPages(o.pages)) return null;
    if (!isNum(o.from) || o.from < 0 || o.from >= o.pages.length) return null;
    if (!isNumOrNull(o.startedAt) || !isNumOrNull(o.pausedAt) || !isNumOrNull(o.lastSeen)) return null;
    if (!Array.isArray(o.marks) || !o.marks.every(isNum)) return null;
    if (o.from + o.marks.length > o.pages.length) return null;
    for (var k = 1; k < o.marks.length; k++) if (o.marks[k] < o.marks[k - 1]) return null;
    if (!Array.isArray(o.pauses) || !o.pauses.every(function (p) { return p && isNum(p.s) && isNum(p.e); })) return null;
    var away = o.away == null ? null : o.away;
    if (away && !(isNum(away.s) && isNum(away.e))) return null;
    if (away && o.pausedAt == null) return null;
    if (o.startedAt == null && (o.marks.length || o.pauses.length || o.pausedAt != null)) return null;
    var run = newRun(o.ver, o.rev, o.pages, o.from);
    run.startedAt = o.startedAt;
    run.marks = o.marks.slice();
    // 終わりが始めより前の止めていた時間は、長さ 0 にする（練習ごと捨てない）
    run.pauses = o.pauses.map(function (p) { return { s: p.s, e: Math.max(p.s, p.e) }; });
    run.pausedAt = o.pausedAt;
    run.away = away ? { s: away.s, e: away.e } : null;
    run.lastSeen = o.lastSeen == null ? o.startedAt : o.lastSeen;
    run.result = o.result || null;
    // 測り終えたのに結果がない（結果を作る前に閉じた）ときは作り直す
    if (!run.result && run.startedAt != null && run.from + run.marks.length > lastIndex(run)) run.result = buildResult(run);
    return run;
  }

  // 開き直したときにどの画面を出すか（復元の決めごと）:
  //   "result" … 結果の画面（残すかを選ぶまで）
  //   "ready"  … 開始の画面（まだタップで計り始めていない）
  //   "paused" … 練習中・一時停止
  //   "running"… 練習中
  // 練習中なら、このあと onShow を呼ぶ（離れていた時間が長ければ選択を出す）
  function screenOf(run) {
    if (!run) return null;
    if (run.result) return "result";
    if (run.startedAt == null) return "ready";
    return run.pausedAt != null ? "paused" : "running";
  }

  function emptyData() {
    return { app: "pacely", version: DATA_VERSION, selected: null, known: {}, edits: {}, wakeLock: true, lastExport: null, runs: [] };
  }

  // pacely:data の文字列を読む。返す値は loadRun と同じ形（{ data } か { error }）。
  // 壊れているときに空で始めないのは画面の側の決まり（error を見て保存を止める）
  function loadData(text) {
    if (text == null) return { data: emptyData() };
    var o;
    try { o = JSON.parse(text); } catch (e) { return { error: "broken" }; }
    if (!o || typeof o !== "object" || o.app !== "pacely") return { error: "broken" };
    if (isNum(o.version) && o.version > DATA_VERSION) return { error: "newer" };
    if (o.version !== 1 || !Array.isArray(o.runs)) return { error: "broken" };
    var d = emptyData();
    // 記録のほかの値は、形が違えば初めの値にする
    if (typeof o.selected === "string") d.selected = o.selected;
    if (isObj(o.known)) for (var id in o.known) if (isNum(o.known[id])) d.known[id] = o.known[id];
    if (isObj(o.edits)) for (var vid in o.edits) {
      var e = o.edits[vid], ok = {};
      if (!isObj(e)) continue;
      for (var i in e) if (/^\d+$/.test(i) && isNum(e[i]) && e[i] >= 0) ok[i] = e[i];
      if (Object.keys(ok).length) d.edits[vid] = ok;
    }
    if (typeof o.wakeLock === "boolean") d.wakeLock = o.wakeLock;
    if (typeof o.lastExport === "string") d.lastExport = o.lastExport;
    // 形の違う記録は除き、その数を返す（画面の側で元の文字列の控えを残して知らせる）
    d.runs = o.runs.filter(validRecord);
    var dropped = o.runs.length - d.runs.length;
    return dropped ? { data: d, dropped: dropped } : { data: d };
  }

  function isObj(x) { return !!x && typeof x === "object" && !Array.isArray(x); }

  // runs[] の1つ（buildResult の形に id を足したもの）として使えるか
  function validRecord(r) {
    if (!isObj(r) || typeof r.id !== "string" || typeof r.ver !== "string" || typeof r.at !== "string") return false;
    if (!isNum(r.rev) || !isNum(r.from) || !isNum(r.to) || !isNum(r.total) || !isNum(r.targetTotal)) return false;
    if (r.kind !== "full" && r.kind !== "part") return false;
    return Array.isArray(r.pages) && r.pages.length > 0 && r.pages.every(function (p) {
      return isObj(p) && isNum(p.i) && p.i >= 0 && isNum(p.sec) && isNum(p.target);
    });
  }

  // ---------- 目標 ----------

  // 版の目標に手で直した値（{ "5": 40 }）を入れる
  function effectivePages(version, edits) {
    edits = edits || {};
    return version.pages.map(function (p, i) {
      var sec = Object.prototype.hasOwnProperty.call(edits, String(i)) ? edits[String(i)] : p.sec;
      return { label: p.label, title: p.title, sec: sec };
    });
  }

  function sumSec(pages) { return pages.reduce(function (t, p) { return t + p.sec; }, 0); }

  // targets.json の形を確かめる。使えるなら true（知らない format・形が違うものは使わない）
  var TARGETS_FORMAT = 1;
  function validTargets(o) {
    if (!o || typeof o !== "object" || o.app !== "pacely" || o.format !== TARGETS_FORMAT) return false;
    if (!Array.isArray(o.versions) || !o.versions.length) return false;
    var ids = {};
    return o.versions.every(function (v) {
      if (!v || typeof v.id !== "string" || !v.id || ids[v.id] || !isNum(v.rev) || !validPages(v.pages)) return false;
      ids[v.id] = true;
      return true;
    });
  }

  function findVersion(targets, id) {
    if (!targets) return null;
    for (var k = 0; k < targets.versions.length; k++) if (targets.versions[k].id === id) return targets.versions[k];
    return null;
  }

  // 新しく読めた targets.json を data に当てる（data をその場で書き換える）。
  // prev: 前に読めていた targets（なければ null）。返す値: 上に1行ずつ出す知らせの文の配列
  // - 新しい版が届いた → それを選んだ状態にして「ver300 が届きました」（初めて開いたときは知らせない）
  // - 同じ版の rev が上がった → 「ver200 の目標が新しくなりました（合計 9:30 → 9:00。手で直した 2 ページはそのまま）」
  //   ページ数が変わったら、その版の手で直した値を消して知らせる（番号がずれるため）
  function applyTargets(data, targets, prev) {
    var notes = [];
    var first = Object.keys(data.known).length === 0;
    var arrived = null;
    targets.versions.forEach(function (v) {
      var known = data.known[v.id];
      if (known == null) {
        arrived = v;
        if (!first) notes.push(v.id + " が届きました");
      } else if (v.rev > known) {
        var old = findVersion(prev, v.id);
        var edits = data.edits[v.id] || {};
        var nEdits = Object.keys(edits).length;
        var oldPages = old ? old.pages : null;
        var changedCount = oldPages ? oldPages.length !== v.pages.length
          : Object.keys(edits).some(function (k) { return +k >= v.pages.length; });
        var line = v.id + " の目標が新しくなりました（";
        line += oldPages ? "合計 " + formatSec(sumSec(oldPages)) + " → " + formatSec(sumSec(v.pages)) : "合計 " + formatSec(sumSec(v.pages));
        if (nEdits && changedCount) {
          delete data.edits[v.id];
          line += "。ページ数が変わったので、手で直した " + nEdits + " ページを元に戻しました";
        } else if (nEdits) {
          line += "。手で直した " + nEdits + " ページはそのまま";
        }
        notes.push(line + "）");
      }
      data.known[v.id] = v.rev;
    });
    if (arrived) data.selected = arrived.id;
    if (!findVersion(targets, data.selected)) data.selected = targets.versions[targets.versions.length - 1].id;
    return notes;
  }

  // ---------- 書き出し ----------

  // ファイル名 pacely-records-YYYY-MM-DD-HHMM.json（同じ日に2回書き出しても名前がぶつからないように）
  function exportName(ms) {
    var d = new Date(ms);
    return "pacely-records-" + d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      "-" + pad2(d.getHours()) + pad2(d.getMinutes()) + ".json";
  }

  // 中身: version・exportedAt・runs・各版の目標（手で直した値を入れたもの）
  function buildExport(data, targets, ms) {
    return {
      app: "pacely",
      version: 1,
      exportedAt: new Date(ms).toISOString(),
      runs: data.runs,
      targets: targets ? targets.versions.map(function (v) {
        var pages = effectivePages(v, data.edits[v.id]);
        return { id: v.id, rev: v.rev, total: sumSec(pages), edited: Object.keys(data.edits[v.id] || {}).map(Number), pages: pages };
      }) : []
    };
  }

  root.PacelyCalc = {
    sumSec: sumSec, validTargets: validTargets, validRecord: validRecord, findVersion: findVersion, applyTargets: applyTargets,
    exportName: exportName, buildExport: buildExport,
    RUN_VERSION: RUN_VERSION, DATA_VERSION: DATA_VERSION,
    GREEN_LIMIT: GREEN_LIMIT, DOUBLE_TAP_MS: DOUBLE_TAP_MS, AWAY_MS: AWAY_MS, JUMP_MS: JUMP_MS,
    newRun: newRun, start: start, elapsed: elapsed, pausedMs: pausedMs, currentIndex: currentIndex, state: state,
    roundSec: roundSec, colorOf: colorOf, wordOf: wordOf, formatDiff: formatDiff, formatClock: formatClock, formatSec: formatSec,
    tap: tap, undo: undo, resumeFromResult: resumeFromResult, pause: pause, resume: resume, quit: quit,
    buildResult: buildResult, slowInResult: slowInResult, slowPages: slowPages,
    onTick: onTick, onHide: onHide, onShow: onShow, resolveAway: resolveAway, awayMs: awayMs,
    loadRun: loadRun, migrateRun: migrateRun, screenOf: screenOf, emptyData: emptyData, loadData: loadData,
    effectivePages: effectivePages
  };
})(typeof window !== "undefined" ? window : globalThis);
