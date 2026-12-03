// Pacely の試しのページ（実機で4つを確かめる）。本物の画面を作ったら消す
"use strict";

(function () {
  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  var standalone = window.matchMedia("(display-mode: standalone)").matches;
  $("mode").textContent = standalone ? "ホーム画面から開いています" : "ブラウザーで開いています（ホーム画面に追加して試すと本番と同じ）";

  // 1. 書き出し
  $("export").addEventListener("click", function () {
    var d = new Date();
    var name = "pacely-records-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".json";
    var body = JSON.stringify({ app: "pacely", version: 1, trial: true, exportedAt: d.toISOString(), runs: [] }, null, 2);
    var url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    $("exportOut").textContent = "書き出した名前: " + name;
  });

  // 3. 画面を消さない（Wake Lock）
  var lock = null, wanted = false, since = 0;
  function wakeText(s) { $("wakeOut").textContent = s; }
  function acquire() {
    if (!("wakeLock" in navigator)) { wakeText("このブラウザーでは使えません"); return; }
    navigator.wakeLock.request("screen").then(function (l) {
      lock = l;
      wakeText("画面を消さないようにしました");
      l.addEventListener("release", function () { lock = null; if (wanted) wakeText("外れました（画面に戻ると取り直します）"); });
    }).catch(function () { wakeText("取れませんでした（画面を開いたまま、もう一度押してください）"); });
  }
  $("wake").addEventListener("click", function () { wanted = true; since = Date.now(); acquire(); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && wanted && !lock) acquire();
  });
  setInterval(function () {
    if (!wanted) return;
    var t = Math.floor((Date.now() - since) / 1000);
    $("clock").textContent = Math.floor(t / 60) + ":" + pad(t % 60);
  }, 1000);

  // 4. 「戻る」
  // Chrome は、タップなどの操作なしに積んだ履歴を「戻る」で飛ばす。
  // そこで、タップのたびに履歴を BUFFER 個まで積み足しておく（「戻る」1回で1つ減る）
  var BUFFER = 10;
  var backs = 0, armed = false, depth = 0;
  function backText(s) { $("backOut").textContent = s + "\n残り: " + depth + " 回"; }
  function topUp() {
    while (depth < BUFFER) { depth++; history.pushState({ pacely: depth }, ""); }
  }
  $("startBack").addEventListener("click", function () {
    armed = true;
    topUp();
    backText("始めました。スマホの「戻る」を続けて何回か押してください");
  });
  document.addEventListener("click", function (e) {
    if (armed && e.target.id !== "startBack" && depth < BUFFER) {
      topUp();
      backText("画面のタップで積み足しました（" + backs + " 回受け取り済み）");
    }
  });
  window.addEventListener("popstate", function (e) {
    if (!armed) return;
    backs++;
    depth = e.state && e.state.pacely ? e.state.pacely : 0;
    backText("「戻る」を受け取りました（" + backs + " 回）。本物ではここで一時停止にします");
  });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
