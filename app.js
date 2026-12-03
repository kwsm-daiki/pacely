// Pacely の画面。計算は calc.js（PacelyCalc）にまかせ、ここは描くことと保存だけ
"use strict";

(function () {
  var APP_VERSION = "0.1.1";
  var C = window.PacelyCalc;
  var KEY_DATA = "pacely:data", KEY_RUN = "pacely:run", KEY_TARGETS = "pacely:targets";
  var TARGETS_VERSION = 1;  // pacely:targets の形の番号
  var HISTORY_BUFFER = 10;  // 「戻る」でアプリが閉じないように積んでおく履歴の数

  var params = new URLSearchParams(location.search);
  var DEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";

  // 今の時刻。試験用サーバー（localhost）のときだけ ?speed=10 で早送りする
  var SPEED = DEV && +params.get("speed") > 0 ? +params.get("speed") : 1;
  // 早送りの起点は読み直しても変えない（変えると時計が戻ったように見える）
  var T0 = Date.now();
  if (SPEED !== 1) {
    try {
      var savedT0 = +sessionStorage.getItem("pacely-dev-t0");
      if (savedT0 > 0) T0 = savedT0; else sessionStorage.setItem("pacely-dev-t0", String(T0));
    } catch (e) { /* 何もしない */ }
  }
  function now() { return SPEED === 1 ? Date.now() : Math.round(T0 + (Date.now() - T0) * SPEED); }

  // ---------- 小さな道具 ----------

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") n.textContent = v;
      else if (k === "cls") n.className = v;
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
      else if (k === "value") n.value = v;
      else if (k === "checked") n.checked = !!v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return n;
  }
  var SVGNS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, kids) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function rid() {
    var a = new Uint8Array(9);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* 何もしない */ } }

  // 「12/4 21:03」
  function dateText(at) { return +at.slice(5, 7) + "/" + +at.slice(8, 10) + " " + at.slice(11, 16); }
  // 「p5　実験の目的」（表紙のように番号と題が同じときは1つだけ）
  function pageText(p) { return p.label === p.title ? p.label : p.label + "　" + p.title; }
  function diffClass(d) { var c = C.colorOf(d); return c === "red" ? "late" : c === "blue" ? "early" : ""; }

  function iconSvg(name) {
    var paths = {
      play: "M7 4v16l13-8z",
      chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
      gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
    };
    return svg("svg", { viewBox: "0 0 24 24", width: 24, height: 24, fill: "none", stroke: "currentColor",
      "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
      [svg("path", { d: paths[name] })]);
  }

  // ---------- 状態 ----------

  var state = {
    data: null,
    dataError: null,   // "broken"・"newer"。保存を止める
    targets: null,     // 使える targets.json（読めた最新か、前の控え）
    targetsError: null,// "none"（一度も読めていない）
    notices: [],       // 上に1行ずつ出す知らせ（この起動の間だけ）
    tab: "home",
    view: null,        // 各タブの中の画面 { name: "detail", id } など
    fromIndex: null,   // 「途中のページから」で選んだページ
    pickFrom: false,
    recVer: null,      // 記録の画面で選んでいる版
    run: null,         // 練習中の状態（pacely:run）
    runBlocked: null   // pacely:run が新しい形で読めないとき
  };

  // ---------- 保存と読み込み ----------

  var lastSavedData = null;
  var lastRawData = null;   // 最後に読んだ・保存した pacely:data の文字列（ほかの画面が変えたかを見るため）
  var staleByOtherTab = false;  // ほかの画面（タブ）が記録・練習を変えた。保存を止め、見えたら読み直す
  function loadData() {
    var raw = lsGet(KEY_DATA);
    lastRawData = raw;
    var r = C.loadData(raw);
    if (r.error) {
      state.dataError = r.error;
      if (r.error === "broken") lsSet(KEY_DATA + ".broken", raw);
      state.data = C.emptyData();
    } else {
      state.data = r.data;
      if (r.dropped) {
        lsSet(KEY_DATA + ".broken", raw);
        toast("読めない記録が " + r.dropped + " 件あったので、使いませんでした", null, null, 5000);
      }
    }
    lastSavedData = JSON.stringify(state.data);
  }

  // 保存できたら true。失敗したら画面の中のデータを最後に保存できたものに戻す
  function saveData() {
    if (state.dataError) {
      state.data = JSON.parse(lastSavedData);
      toast("データが読めないため、保存を止めています");
      return false;
    }
    if (staleByOtherTab || lsGet(KEY_DATA) !== lastRawData) {
      state.data = JSON.parse(lastSavedData);
      staleByOtherTab = true;
      toast("ほかの画面で記録が変わりました。読み直します", null, null, 1500);
      setTimeout(function () { location.reload(); }, 1500);
      return false;
    }
    var json = JSON.stringify(state.data);
    try {
      if (DEV && params.get("failsave") === "1") throw new Error("test");
      localStorage.setItem(KEY_DATA, json);
      lastSavedData = json;
      lastRawData = json;
      return true;
    } catch (e) {
      state.data = JSON.parse(lastSavedData);
      toast("保存できませんでした（スマホの保存場所がいっぱいかもしれません）");
      return false;
    }
  }

  var runSaveFailed = false;
  function saveRun() {
    if (staleByOtherTab) return;
    if (!state.run) { lsDel(KEY_RUN); return; }
    var ok = !(DEV && params.get("failsave") === "1") && lsSet(KEY_RUN, JSON.stringify(state.run));
    if (!ok && !runSaveFailed) toast("練習の途中の保存ができませんでした（アプリを閉じると続きに戻れません）", null, null, 5000);
    runSaveFailed = !ok;
  }

  // ほかの画面（タブ）で記録や練習が変わったら、古い中身で上書きしないように読み直す
  // pacely:run は lastSeen だけの変化（1秒ごとの保存）では読み直さない
  function runCore(raw) {
    if (!raw) return "";
    try { var o = JSON.parse(raw); delete o.lastSeen; return JSON.stringify(o); } catch (e) { return raw; }
  }
  function markStale() {
    staleByOtherTab = true;
    if (document.visibilityState === "visible") location.reload();
  }
  window.addEventListener("storage", function (e) {
    if (e.key === KEY_DATA) { if (e.newValue !== lastRawData) markStale(); }
    else if (e.key === KEY_RUN) {
      if (runCore(e.newValue) !== runCore(state.run ? JSON.stringify(state.run) : null)) markStale();
    } else if (e.key === null) markStale();
  });

  function loadRunState() {
    var raw = lsGet(KEY_RUN);
    var r = C.loadRun(raw);
    if (r.error === "newer") { state.runBlocked = "newer"; return; }
    if (r.error === "broken") {
      lsSet(KEY_RUN + ".broken", raw);
      lsDel(KEY_RUN);
      toast("前の練習の途中のデータが読めなかったので、使いませんでした", null, null, 5000);
      return;
    }
    state.run = r.run;
  }

  // targets.json: 控えを先に使い、ネットから読めたら入れ替える
  function loadTargetsCache() {
    var raw = lsGet(KEY_TARGETS);
    if (!raw) return null;
    try {
      var o = JSON.parse(raw);
      if (o && o.version === TARGETS_VERSION && C.validTargets(o.targets)) return o.targets;
    } catch (e) { /* 使わない */ }
    return null;
  }

  function fetchTargets() {
    // 手元の試しだけ: ?slowtargets=5000 で、読み終わりを遅らせる（設定で打っている途中に読み終わるときを試す）
    var wait = DEV && +params.get("slowtargets") > 0 ? +params.get("slowtargets") : 0;
    return new Promise(function (ok) { setTimeout(ok, wait); }).then(function () {
      return fetch("targets.json", { cache: "no-cache" });
    }).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.json();
    }).then(function (t) {
      if (!C.validTargets(t)) throw new Error("bad");
      return t;
    });
  }

  // 記録に当てられなかった（保存に失敗した）ときは false
  function useTargets(t, prev) {
    state.targets = t;
    state.targetsError = null;
    if (state.dataError) return true;
    var before = JSON.stringify(state.data);
    var notes = C.applyTargets(state.data, t, prev);
    if (JSON.stringify(state.data) !== before && !saveData()) return false;
    state.notices = state.notices.concat(notes);
    return true;
  }

  function selectedVersion() {
    if (!state.targets) return null;
    // データが読めないときなど、選んだ版がなければ最後の版
    return C.findVersion(state.targets, state.data.selected) || state.targets.versions[state.targets.versions.length - 1];
  }
  function editsOf(id) { return state.data.edits[id] || {}; }
  function pagesOf(v) { return C.effectivePages(v, editsOf(v.id)); }

  // その版のページの名前（targets にない古い版は番号だけ）
  function pageName(ver, i) {
    var v = state.targets && C.findVersion(state.targets, ver);
    var p = v && v.pages[i];
    return p ? pageText(p) : (i + 1) + "枚目";
  }

  // ---------- 知らせ（下に出る） ----------

  var toastTimer = null;
  function toast(msg, actionLabel, action, ms) {
    var t = document.getElementById("toast");
    t.textContent = "";
    t.appendChild(el("span", { text: msg }));
    if (actionLabel) {
      t.appendChild(el("button", { cls: "link", text: "　" + actionLabel, onclick: function () { t.hidden = true; action(); } }));
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, ms || 3000);
  }

  function confirmBox(msg) { return window.confirm(msg); }

  // ---------- 描く ----------

  function render() {
    var app = document.getElementById("app");
    app.textContent = "";
    runRefs = null;
    syncWake();
    var inRun = !!state.run;
    document.body.classList.toggle("running", inRun);
    if (inRun) {
      renderRun(app);
      return;
    }
    renderTabs();
    banners(app);
    if (state.tab === "records") renderRecords(app);
    else if (state.tab === "settings") renderSettings(app);
    else renderHome(app);
  }

  var TABS = [
    { id: "home", label: "練習", icon: "play" },
    { id: "records", label: "記録", icon: "chart" },
    { id: "settings", label: "設定", icon: "gear" }
  ];
  function renderTabs() {
    var nav = document.getElementById("tabs");
    nav.textContent = "";
    TABS.forEach(function (t) {
      nav.appendChild(el("button", {
        type: "button",
        "aria-current": state.tab === t.id ? "page" : null,
        onclick: function () { state.tab = t.id; state.view = null; render(); window.scrollTo(0, 0); }
      }, [iconSvg(t.icon), el("span", { text: t.label })]));
    });
  }

  function banners(app) {
    if (state.dataError === "broken") {
      app.appendChild(el("div", { cls: "banner", text: "データが読めません。読めなかったデータは消さずに残しています。今は保存を止めています。" }));
    } else if (state.dataError === "newer") {
      app.appendChild(el("div", { cls: "banner", text: "新しい版の Pacely で保存したデータです。アプリを開き直すと新しい版になります。それまで保存を止めています。" }));
    }
    if (state.runBlocked) {
      app.appendChild(el("div", { cls: "banner", text: "新しい版の Pacely で始めた練習が残っています。アプリを開き直してください。" }));
    }
    state.notices.forEach(function (msg, k) {
      app.appendChild(el("div", { cls: "notice" }, [
        el("span", { text: msg }),
        el("button", { type: "button", "aria-label": "閉じる", text: "×", onclick: function () { state.notices.splice(k, 1); render(); } })
      ]));
    });
  }

  // ---------- 始める前 ----------

  function renderHome(app) {
    app.appendChild(el("h1", { text: "Pacely" }));
    var v = selectedVersion();
    if (!v) {
      app.appendChild(el("div", { cls: "card", text: state.targetsError === "none"
        ? "目標のファイルが読めません。ネットにつないで開き直してください。" : "目標のファイルを読んでいます…" }));
      return;
    }
    var pages = pagesOf(v);
    app.appendChild(el("div", { cls: "card" }, [
      el("div", { cls: "row" }, [
        el("div", { cls: "grow" }, [
          el("div", { text: v.id + "・" + pages.length + "ページ" }),
          el("div", { cls: "sub", text: "合計の目標" })
        ]),
        el("div", { cls: "big-num num", text: C.formatSec(C.sumSec(pages)) })
      ])
    ]));

    var canStart = !state.runBlocked;
    app.appendChild(el("button", { type: "button", cls: "btn primary huge", disabled: !canStart, text: "通しで練習",
      onclick: function () { startReady(v, 0); } }));

    if (!state.pickFrom) {
      app.appendChild(el("button", { type: "button", cls: "btn", disabled: !canStart, text: "途中のページから",
        onclick: function () { state.pickFrom = true; if (state.fromIndex == null || state.fromIndex >= pages.length) state.fromIndex = 1; render(); } }));
    } else {
      var sel = el("select", { "aria-label": "始めるページ", onchange: function () { state.fromIndex = +sel.value; } },
        pages.map(function (p, i) {
          return el("option", { value: String(i), text: pageText(p) + "（" + p.sec + "秒）" });
        }));
      sel.value = String(state.fromIndex);
      app.appendChild(el("div", { cls: "card" }, [
        el("h2", { text: "始めるページ" }),
        sel,
        el("button", { type: "button", cls: "btn primary", disabled: !canStart, text: "このページから始める",
          onclick: function () { startReady(v, +sel.value); } }),
        el("button", { type: "button", cls: "link", text: "やめる", onclick: function () { state.pickFrom = false; render(); } })
      ]));
    }

    var runs = state.data.runs.filter(function (r) { return r.ver === v.id; });
    var last = runs[runs.length - 1];
    var card = el("div", { cls: "card" }, [el("h2", { text: "前の練習" })]);
    if (!last) card.appendChild(el("div", { cls: "sub", text: "この版の記録はまだありません" }));
    else card.appendChild(runLine(last, function () { state.tab = "records"; state.recVer = last.ver; state.view = { name: "detail", id: last.id }; render(); }));
    app.appendChild(card);
  }

  // 練習の一覧の1行（日付・通しか一部・合計・差）
  function runLine(r, onclick) {
    var d = r.total - r.targetTotal;
    var kind = r.kind === "full" ? "通し" : "一部 " + pageLabel(r.ver, r.from) + "〜" + pageLabel(r.ver, r.to);
    return el("button", { type: "button", cls: "item", onclick: onclick }, [
      el("div", { cls: "grow" }, [
        el("div", { text: dateText(r.at) }),
        el("div", { cls: "sub", text: kind })
      ]),
      el("div", { cls: "num", text: C.formatClock(r.total * 1000) }),
      el("div", { cls: "num " + diffClass(d), text: C.formatDiff(d) })
    ]);
  }
  function pageLabel(ver, i) {
    var v = state.targets && C.findVersion(state.targets, ver);
    return v && v.pages[i] ? v.pages[i].label : (i + 1) + "枚目";
  }

  // ---------- 練習 ----------

  function startReady(v, from) {
    if (state.runBlocked) return;
    state.pickFrom = false;
    state.run = C.newRun(v.id, v.rev, pagesOf(v), from);
    saveRun();
    topUpHistory();
    render();
  }

  // Android の「戻る」: 履歴を積んでおき、popstate で受け取る（2026-12-04 に実機で確かめた形）
  var historyDepth = 0, unwinding = false;
  function topUpHistory() {
    while (historyDepth < HISTORY_BUFFER) { historyDepth++; history.pushState({ pacely: historyDepth }, ""); }
  }
  // 練習が終わったら積んだ履歴を戻しておく（アプリを閉じるのに何回も「戻る」を押さなくてよいように）
  function unwindHistory() {
    var n = history.state && history.state.pacely ? history.state.pacely : 0;
    historyDepth = 0;
    if (n > 0) { unwinding = true; history.go(-n); }
  }
  window.addEventListener("popstate", function (e) {
    historyDepth = e.state && e.state.pacely ? e.state.pacely : 0;
    if (unwinding) { if (!historyDepth) unwinding = false; return; }
    var run = state.run;
    if (!run) return;
    var scr = C.screenOf(run);
    if (scr === "ready") { endRun(); toast("練習を始めずに戻りました"); return; }
    if (scr === "running") {
      C.pause(run, now());
      saveRun();
      render();
      toast("一時停止しました");
    }
  });

  function endRun() {
    state.run = null;
    lsDel(KEY_RUN);
    releaseWake();
    unwindHistory();
    render();
  }

  var runRefs = null;  // 練習中の画面で、毎秒書き換える所
  var flashTimer = null;

  function runTitle(run) {
    var kind = run.from === 0 ? "通し" : "一部（" + run.pages[run.from].label + " から）";
    return run.ver + "・" + kind;
  }

  function renderRun(app) {
    var run = state.run;
    if (run.result) { renderResult(app); return; }
    var scr = C.screenOf(run);

    if (scr === "ready") {
      var box = el("div", { cls: "run ready" }, [
        el("button", { type: "button", cls: "back", text: "← 戻る", onclick: function (e) { e.stopPropagation(); endRun(); } }),
        el("div", { cls: "tap", onclick: function () { startMeasuring(); } }, [
          el("div", { cls: "center" }, [
            el("div", { cls: "msg", text: runTitle(run) }),
            el("div", { cls: "msg sub", text: pageText(run.pages[run.from]) + " から" }),
            el("div", { cls: "hint", text: "画面をタップで開始" }),
            el("div", { cls: "msg sub", text: "（タップした時から計ります）" })
          ])
        ])
      ]);
      app.appendChild(box);
      return;
    }

    var refs = {};
    refs.box = el("div", { cls: "run" });
    refs.flash = el("div", { cls: "flash" });
    refs.top1 = el("span", { text: runTitle(run) });
    refs.top2 = el("span", { cls: "num" });
    refs.lbl = el("span", { cls: "lbl" });
    refs.ttl = el("span", { cls: "ttl" });
    refs.count = el("div", { cls: "count num" });
    refs.diff = el("div", { cls: "diff num" });
    refs.word = el("div", { cls: "word" });
    refs.pageinfo = el("div", { cls: "pageinfo num" });
    var center = el("div", { cls: "center" }, [refs.diff, refs.word, refs.pageinfo]);
    var bar;

    if (run.away) {
      var m = C.formatClock(C.awayMs(run));
      center = el("div", { cls: "center" }, [
        el("div", { cls: "hint", text: m + " 離れていました" }),
        el("div", { cls: "msg", text: "この間をどうしますか？" })
      ]);
      bar = el("div", { cls: "bar col" }, [
        el("button", { type: "button", cls: "main", text: "続ける（その間も数える）", onclick: function () { chooseAway("continue"); } }),
        el("button", { type: "button", text: "離れていた分を止めていた時間にする", onclick: function () { chooseAway("pause"); } }),
        el("button", { type: "button", text: "やめる", onclick: function () { chooseAway("quit"); } })
      ]);
    } else if (scr === "paused") {
      center.appendChild(el("div", { cls: "hint", text: "一時停止中" }));
      bar = el("div", { cls: "bar" }, [
        el("button", { type: "button", cls: "main", text: "再開", onclick: function () { doResume(); } }),
        el("button", { type: "button", text: "やめる", onclick: function () { doQuit(); } })
      ]);
    } else {
      bar = el("div", { cls: "bar" }, [
        el("button", { type: "button", text: "1つ戻す", onclick: function () { doUndo(); } }),
        el("button", { type: "button", text: "一時停止", onclick: function () { doPause(); } })
      ]);
    }

    var tap = el("div", { cls: "tap", onclick: function () { doTap(); } }, [
      el("div", { cls: "top" }, [refs.top1, refs.top2]),
      el("div", { cls: "page" }, [refs.lbl, refs.ttl]),
      refs.count,
      center
    ]);
    refs.box.appendChild(tap);
    refs.box.appendChild(bar);
    refs.box.appendChild(refs.flash);
    app.appendChild(refs.box);
    runRefs = refs;
    updateRun();
  }

  // 毎秒（と操作のたび）に数字と色を書き換える
  function updateRun() {
    var run = state.run, r = runRefs;
    if (!run || !r || run.result) return;
    var s = C.state(run, now());
    var p = run.pages[s.index];
    var paused = s.paused;
    r.box.className = "run " + (paused ? "gray" : C.colorOf(s.diff));
    r.top2.textContent = "経過 " + C.formatClock(s.elapsed) + " / 目標 " + C.formatClock(s.target);
    r.lbl.textContent = p.label;
    r.ttl.textContent = p.label === p.title ? "" : p.title;
    r.count.textContent = s.count + " / " + s.total + " 枚目";
    var dt = C.formatDiff(s.diff);
    r.diff.textContent = dt;
    r.diff.classList.toggle("long", dt.length > 5);
    r.word.textContent = C.wordOf(s.diff) || "目標どおり";
    // このページの差は、目標を超えたときだけ出す（早いかはタップしたときにわかる）
    r.pageinfo.textContent = "このページ " + C.formatClock(s.pageElapsed) + " / 目標 " + C.formatClock(s.pageTarget) +
      (C.roundSec(s.pageDiff) > 0 ? "（" + C.formatDiff(s.pageDiff) + "）" : "");
  }

  function startMeasuring() {
    var run = state.run;
    C.start(run, now());
    saveRun();
    topUpHistory();
    acquireWake();
    render();
  }

  function doTap() {
    var run = state.run;
    if (!run) return;
    topUpHistory();
    var t = now();
    var r = C.tap(run, t);
    if (r === "ignore") return;
    if (r === "finish") {
      // 結果を見ている間は数えない（「戻って続ける」で戻ったときは一時停止から）
      if (run.pausedAt == null) run.pausedAt = t;
      saveRun();
      releaseWake();
      render();
      return;
    }
    saveRun();
    updateRun();
    var f = runRefs && runRefs.flash;
    if (f) {
      f.classList.add("on");
      clearTimeout(flashTimer);
      flashTimer = setTimeout(function () { f.classList.remove("on"); }, 60);
    }
  }

  function doUndo() {
    var run = state.run;
    topUpHistory();
    if (C.undo(run)) {
      saveRun();
      updateRun();
      toast(run.pages[C.currentIndex(run)].label + " に戻しました", null, null, 1500);
    } else {
      toast("始めたページなので戻せません", null, null, 1500);
    }
  }

  function doPause() {
    topUpHistory();
    C.pause(state.run, now());
    saveRun();
    render();
  }

  function doResume() {
    topUpHistory();
    C.resume(state.run, now());
    saveRun();
    acquireWake();
    render();
  }

  function doQuit() {
    var res = C.quit(state.run);
    if (!res) {
      endRun();
      toast("測り終えたページがないので、記録はありません");
      return;
    }
    saveRun();
    releaseWake();
    render();
  }

  function chooseAway(choice) {
    var run = state.run;
    topUpHistory();
    C.resolveAway(run, choice, now());
    if (choice === "quit" && !run.result) {
      endRun();
      toast("測り終えたページがないので、記録はありません");
      return;
    }
    saveRun();
    render();
  }

  // ---------- 練習が終わったとき ----------

  function renderResult(app) {
    var run = state.run, res = run.result;
    var d = res.total - res.targetTotal;
    var finished = run.from + run.marks.length > run.pages.length - 1;
    var slow = C.slowInResult(res, 3);
    var inner = el("div", { cls: "inner" }, [
      el("h1", { text: finished ? "練習が終わりました" : "練習をやめました" }),
      el("div", { cls: "sub", text: runTitle(run) + (res.kind === "part" ? "　" + run.pages[res.from].label + "〜" + run.pages[res.to].label : "") }),
      el("div", { cls: "card" }, [
        el("div", { cls: "row" }, [
          el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "合計" }), el("div", { cls: "big-num num", text: C.formatClock(res.total * 1000) })]),
          el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "目標" }), el("div", { cls: "big-num num", text: C.formatSec(res.targetTotal) })]),
          el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "差" }), el("div", { cls: "big-num num " + diffClass(d), text: C.formatDiff(d) })])
        ])
      ]),
      el("div", { cls: "card" }, [el("h2", { text: "遅れたページ" })].concat(slow.length ? [
        el("ul", { cls: "list" }, slow.map(function (p) {
          var pg = run.pages[p.i];
          return el("li", {}, [el("div", { cls: "item" }, [
            el("div", { cls: "grow", text: pageText(pg) }),
            el("div", { cls: "num late", text: C.formatDiff(p.diff) })
          ])]);
        }))
      ] : [el("div", { cls: "sub", text: "遅れたページはありません" })])),
      el("button", { type: "button", cls: "btn primary huge", text: "記録に残す", onclick: keepResult }),
      el("button", { type: "button", cls: "btn", text: "戻って続ける", onclick: backToRun }),
      el("button", { type: "button", cls: "btn danger", text: "残さない", onclick: dropResult })
    ]);
    app.appendChild(el("div", { cls: "result" }, [inner]));
  }

  function keepResult() {
    var res = state.run.result;
    var rec = { id: rid() };
    for (var k in res) rec[k] = res[k];
    state.data.runs.push(rec);
    if (!saveData()) return;  // 保存できなければ結果を消さずに残す
    endRun();
    toast("記録に残しました");
  }

  function dropResult() {
    if (!confirmBox("この練習を残しません。よいですか？")) return;
    endRun();
    toast("残さずに終えました");
  }

  function backToRun() {
    var run = state.run;
    var finished = run.from + run.marks.length > run.pages.length - 1;
    if (finished) C.resumeFromResult(run);  // 最後の区切りを取り消す
    else run.result = null;
    if (run.pausedAt == null) run.pausedAt = now();
    saveRun();
    topUpHistory();
    render();
  }

  // ---------- 記録 ----------

  function versionsWithRuns() {
    var ids = [];
    if (state.targets) state.targets.versions.forEach(function (v) { ids.push(v.id); });
    state.data.runs.forEach(function (r) { if (ids.indexOf(r.ver) < 0) ids.push(r.ver); });
    return ids;
  }

  function renderRecords(app) {
    if (state.view && state.view.name === "detail") { renderDetail(app, state.view.id); return; }
    app.appendChild(el("h1", { text: "記録" }));
    var ids = versionsWithRuns();
    if (!state.recVer || ids.indexOf(state.recVer) < 0) state.recVer = state.data.selected || ids[ids.length - 1] || null;
    if (!state.data.runs.length) {
      app.appendChild(el("div", { cls: "card sub", text: "まだ練習がありません" }));
      return;
    }
    var sel = el("select", { "aria-label": "版", onchange: function () { state.recVer = sel.value; render(); } },
      ids.slice().reverse().map(function (id) { return el("option", { value: id, text: id }); }));
    sel.value = state.recVer;
    app.appendChild(sel);

    var runs = state.data.runs.filter(function (r) { return r.ver === state.recVer; });
    if (!runs.length) {
      app.appendChild(el("div", { cls: "card sub", text: "この版の記録はまだありません" }));
      return;
    }

    // 合計の移り変わり（通しだけ）
    var full = runs.filter(function (r) { return r.kind === "full"; });
    var gcard = el("div", { cls: "card chart" }, [el("h2", { text: "通しの合計の移り変わり" })]);
    if (!full.length) gcard.appendChild(el("div", { cls: "sub", text: "まだ通しの練習がありません" }));
    else {
      gcard.appendChild(chart(full));
      gcard.appendChild(el("div", { cls: "legend" }, [
        el("span", {}, [el("i"), "合計"]), el("span", {}, [el("i", { cls: "dash" }), "目標"])
      ]));
      if (full.length === 1) gcard.appendChild(el("div", { cls: "sub", text: "通しを2回すると線が出ます" }));
    }
    app.appendChild(gcard);

    // いつも遅れるページ
    var slow = C.slowPages(runs, state.recVer, 3);
    app.appendChild(el("div", { cls: "card" }, [el("h2", { text: "いつも遅れるページ（平均）" })].concat(slow.length ? [
      el("ul", { cls: "list" }, slow.map(function (p) {
        return el("li", {}, [el("div", { cls: "item" }, [
          el("div", { cls: "grow" }, [el("div", { text: pageName(state.recVer, p.i) }), el("div", { cls: "sub", text: p.n + "回の平均" })]),
          el("div", { cls: "num late", text: C.formatDiff(p.avg) })
        ])]);
      }))
    ] : [el("div", { cls: "sub", text: "遅れやすいページはありません" })])));

    // 練習の一覧（新しい順）
    app.appendChild(el("div", { cls: "card" }, [
      el("h2", { text: "練習の一覧" }),
      el("ul", { cls: "list" }, runs.slice().reverse().map(function (r) {
        return el("li", {}, [runLine(r, function () { state.view = { name: "detail", id: r.id }; render(); window.scrollTo(0, 0); })]);
      }))
    ]));
  }

  // 横は練習の順、縦は合計。目標は各練習のときの目標を階段のようにつなぐ点線
  function chart(runs) {
    var W = 340, H = 180, L = 44, R = 10, T = 10, B = 24;
    var vals = [];
    runs.forEach(function (r) { vals.push(r.total, r.targetTotal); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = Math.max(10, (hi - lo) * 0.15);
    lo = Math.max(0, Math.floor((lo - pad) / 10) * 10);
    hi = Math.ceil((hi + pad) / 10) * 10;
    var n = runs.length;
    function x(k) { return n === 1 ? (L + W - R) / 2 : L + (W - L - R) * k / (n - 1); }
    function y(v) { return T + (H - T - B) * (hi - v) / (hi - lo); }
    var kids = [];
    [lo, (lo + hi) / 2, hi].forEach(function (v) {
      kids.push(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "#313741", "stroke-width": 1 }));
      var t = svg("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", "class": "axis" });
      t.textContent = C.formatSec(Math.round(v));
      kids.push(t);
    });
    // 目標の階段
    var half = n === 1 ? 40 : (W - L - R) / (n - 1) / 2;
    var d = "";
    runs.forEach(function (r, k) {
      var x0 = Math.max(L, x(k) - half), x1 = Math.min(W - R, x(k) + half);
      d += (k === 0 ? "M" : "L") + x0.toFixed(1) + " " + y(r.targetTotal).toFixed(1) + " L" + x1.toFixed(1) + " " + y(r.targetTotal).toFixed(1) + " ";
    });
    kids.push(svg("path", { d: d, fill: "none", stroke: "#aab1bb", "stroke-width": 1.5, "stroke-dasharray": "4 4" }));
    if (n > 1) {
      kids.push(svg("polyline", { points: runs.map(function (r, k) { return x(k).toFixed(1) + "," + y(r.total).toFixed(1); }).join(" "),
        fill: "none", stroke: "#7fd1a8", "stroke-width": 2 }));
    }
    runs.forEach(function (r, k) {
      kids.push(svg("circle", { cx: x(k), cy: y(r.total), r: 4, fill: "#7fd1a8" }));
    });
    var first = svg("text", { x: L, y: H - 6, "class": "axis" }); first.textContent = runs[0].at.slice(5, 10).replace("-", "/");
    kids.push(first);
    if (n > 1) {
      var lastT = svg("text", { x: W - R, y: H - 6, "text-anchor": "end", "class": "axis" });
      lastT.textContent = runs[n - 1].at.slice(5, 10).replace("-", "/");
      kids.push(lastT);
    }
    return svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "通しの合計の移り変わり" }, kids);
  }

  function renderDetail(app, id) {
    var r = state.data.runs.filter(function (x) { return x.id === id; })[0];
    app.appendChild(el("button", { type: "button", cls: "link", text: "← 記録", onclick: function () { state.view = null; render(); } }));
    if (!r) { app.appendChild(el("div", { cls: "card sub", text: "この記録はありません" })); return; }
    var d = r.total - r.targetTotal;
    app.appendChild(el("h1", { text: dateText(r.at) + "　" + (r.kind === "full" ? "通し" : "一部") }));
    app.appendChild(el("div", { cls: "card stats" }, [
      el("div", { cls: "row" }, [
        el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "合計" }), el("div", { cls: "big-num num", text: C.formatClock(r.total * 1000) })]),
        el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "目標" }), el("div", { cls: "big-num num", text: C.formatSec(r.targetTotal) })]),
        el("div", { cls: "grow" }, [el("div", { cls: "sub", text: "差" }), el("div", { cls: "big-num num " + diffClass(d), text: C.formatDiff(d) })])
      ]),
      el("div", { cls: "sub", text: r.ver + "（目標の版 " + r.rev + "）" })
    ]));
    var rows = r.pages.map(function (p) {
      var pd = p.sec - p.target;
      return el("tr", {}, [
        el("td", { text: pageName(r.ver, p.i) }),
        el("td", { cls: "num", text: C.formatClock(p.sec * 1000) }),
        el("td", { cls: "num", text: C.formatSec(p.target) }),
        el("td", { cls: "num " + diffClass(pd), text: C.formatDiff(pd) })
      ]);
    });
    app.appendChild(el("div", { cls: "card" }, [
      el("table", { cls: "pages" }, [
        el("thead", {}, [el("tr", {}, [el("th", { text: "ページ" }), el("th", { text: "時間" }), el("th", { text: "目標" }), el("th", { text: "差" })])]),
        el("tbody", {}, rows)
      ])
    ]));
    app.appendChild(el("button", { type: "button", cls: "btn danger", text: "この記録を消す", onclick: function () {
      if (!confirmBox("この記録を消します。元に戻せません。よいですか？")) return;
      var keep = state.data.runs;
      state.data.runs = keep.filter(function (x) { return x.id !== id; });
      if (!saveData()) return;
      state.view = null;
      render();
      toast("記録を消しました");
    } }));
  }

  // ---------- 設定 ----------

  function renderSettings(app) {
    app.appendChild(el("h1", { text: "設定" }));
    var t = state.targets;
    if (t) {
      var sel = el("select", { "aria-label": "使う版", onchange: function () {
        state.data.selected = sel.value;
        saveData();
        render();
      } }, t.versions.slice().reverse().map(function (v) {
        var n = state.data.runs.filter(function (r) { return r.ver === v.id; }).length;
        return el("option", { value: v.id, text: v.id + "（" + (v.added ? v.added.slice(5).replace("-", "/") + " 作成・" : "") + "記録 " + n + "件）" });
      }));
      sel.value = selectedVersion().id;
      app.appendChild(el("div", { cls: "card" }, [el("h2", { text: "使う版" }), sel]));

    } else {
      app.appendChild(el("div", { cls: "card sub", text: "目標のファイルが読めません。ネットにつないで開き直してください。" }));
    }

    app.appendChild(el("div", { cls: "card" }, [
      el("h2", { text: "記録の書き出し" }),
      el("div", { cls: "sub", text: "すべての記録を1つのファイルにして「ダウンロード」に入れます。Syncthing で PC に届きます。" }),
      el("div", { cls: "sub", text: "最後に書き出した日: " + (state.data.lastExport ? dateText(state.data.lastExport) : "まだありません") }),
      el("button", { type: "button", cls: "btn primary", text: "書き出す", onclick: doExport })
    ]));

    var cb = el("input", { type: "checkbox", checked: state.data.wakeLock, onchange: function () {
      state.data.wakeLock = cb.checked;
      if (!saveData()) render();
    } });
    app.appendChild(el("div", { cls: "card" }, [
      el("label", { cls: "switch" }, [cb, el("span", { text: "練習中は画面を消さない" })])
    ]));

    // ページごとの目標は長いので最後に
    var v = selectedVersion();
    if (v) app.appendChild(editCard(v));

    app.appendChild(el("div", { cls: "sub", text: "Pacely " + APP_VERSION }));
  }

  function editCard(v) {
    var edits = editsOf(v.id);
    var pages = pagesOf(v);
    var total = el("span", { cls: "num", text: C.formatSec(C.sumSec(pages)) });
    var card = el("div", { cls: "card" }, [
      el("div", { cls: "row" }, [el("h2", { cls: "grow", text: "ページごとの目標（秒）" }), total])
    ]);
    pages.forEach(function (p, i) {
      var edited = Object.prototype.hasOwnProperty.call(edits, String(i));
      var input = el("input", { type: "number", inputmode: "numeric", min: "0", max: "3600", step: "1", value: String(p.sec),
        "aria-label": p.label + " の目標の秒", onchange: function () {
          var n = Math.round(+input.value);
          if (input.value === "" || !isFinite(n) || n < 0 || n > 3600) { toast("0〜3600 の秒で入れてください"); input.value = String(p.sec); return; }
          var e = state.data.edits[v.id] || {};
          if (n === v.pages[i].sec) delete e[String(i)]; else e[String(i)] = n;
          if (Object.keys(e).length) state.data.edits[v.id] = e; else delete state.data.edits[v.id];
          saveData();
          render();
        } });
      card.appendChild(el("div", { cls: "edit-row" }, [
        el("div", { cls: "grow" }, [
          el("div", {}, [pageText(p), edited ? el("span", { cls: "tag", text: "手で直した" }) : null]),
          edited ? el("button", { type: "button", cls: "link", text: "元に戻す（" + v.pages[i].sec + "秒）", onclick: function () {
            delete state.data.edits[v.id][String(i)];
            if (!Object.keys(state.data.edits[v.id]).length) delete state.data.edits[v.id];
            saveData();
            render();
          } }) : null
        ]),
        input
      ]));
    });
    return card;
  }

  function doExport() {
    if (state.dataError) { toast("データが読めないため、書き出せません"); return; }
    var t = now();
    var body = JSON.stringify(C.buildExport(state.data, state.targets, t), null, 2);
    var name = C.exportName(t);
    var url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    var a = el("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    var d = new Date(t);
    state.data.lastExport = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) +
      "T" + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    saveData();
    render();
    toast("書き出しました（" + name + "）", null, null, 4000);
  }

  // ---------- 画面を消さない（Wake Lock） ----------

  var wake = null, wakePending = false;
  function acquireWake() {
    if (!state.data.wakeLock || wake || wakePending || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    wakePending = true;  // 取っている途中にもう一度呼ばれても、2つ取らないように
    navigator.wakeLock.request("screen").then(function (l) {
      wakePending = false;
      if (wake || !wantWake()) { l.release().catch(function () {}); return; }  // 取れる前に一時停止などになった
      wake = l;
      l.addEventListener("release", function () { if (wake === l) wake = null; });
    }).catch(function () { wakePending = false; /* 取れなくても止めない */ });
  }
  function releaseWake() {
    if (wake) { wake.release().catch(function () {}); wake = null; }
  }
  function wantWake() { return !!state.run && C.screenOf(state.run) === "running" && !state.run.away; }
  // 練習中（離れていたときの選択の後も含む）は取り、一時停止中・ほかの画面では外す
  function syncWake() { if (wantWake()) acquireWake(); else releaseWake(); }

  // ---------- 時計と、画面が隠れる・戻るとき ----------

  function tick() {
    // 画面が隠れている間は数えない（lastSeen を新しくすると「離れていました」が出なくなる）
    if (staleByOtherTab || document.visibilityState !== "visible") return;
    var run = state.run;
    if (!run || run.result || run.startedAt == null) return;
    var r = C.onTick(run, now());
    if (r) {
      saveRun();
      render();
      toast(r === "clockBack" ? "時計が戻ったので一時停止しました" : "時計が大きく進んだので一時停止しました", null, null, 5000);
      return;
    }
    saveRun();
    updateRun();
  }

  function onShowRun() {
    var run = state.run;
    if (!run) return;
    var r = C.onShow(run, now());
    if (r) {
      saveRun();
      render();
      if (r === "clockBack") toast("時計が戻ったので一時停止しました", null, null, 5000);
    }
    if (wantWake()) acquireWake();
  }

  document.addEventListener("visibilitychange", function () {
    if (staleByOtherTab) { if (document.visibilityState === "visible") location.reload(); return; }
    if (!state.run) return;
    if (document.visibilityState === "hidden") {
      C.onHide(state.run, now());
      saveRun();
    } else {
      onShowRun();
    }
  });

  // 入力の欄に打っている途中なら、欄を離れてから描き直す（打っている数字が消えないように）
  function renderWhenIdle() {
    if (state.run) return;
    var a = document.activeElement;
    var busy = a && (a.tagName === "INPUT" || a.tagName === "SELECT") && document.getElementById("app").contains(a);
    if (busy) setTimeout(renderWhenIdle, 500); else render();
  }

  // ---------- 始める ----------

  function init() {
    // 同じ github.io のほかのアプリと保存場所を共有しているので、ブラウザーに消さないよう頼む（断られても何もしない）
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    loadData();
    loadRunState();
    historyDepth = history.state && history.state.pacely ? history.state.pacely : 0;  // 読み直したときは積んだ履歴が残っている
    var cached = loadTargetsCache();
    if (cached) useTargets(cached, cached);
    if (state.run) {
      // 開き直したときは、ここでは履歴を積まない（さわる前に積んだ履歴は、Chrome が「戻る」で飛ばすことがある）。
      // タップ・再開・離れていたときの選択など、画面をさわったときに積む
      onShowRun();
    }
    render();
    setInterval(tick, 250);

    fetchTargets().then(function (t) {
      var prev = loadTargetsCache();
      // 控えは記録に当てられてから保存する（先に保存すると、次に開いたとき「前の目標」が新しいものになってしまう）
      if (useTargets(t, prev) && !lsSet(KEY_TARGETS, JSON.stringify({ version: TARGETS_VERSION, targets: t }))) {
        toast("目標の控えを保存できませんでした");
      }
      renderWhenIdle();
    }).catch(function () {
      if (!state.targets) {
        state.targetsError = "none";
        renderWhenIdle();
      }
    });

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  init();
})();
