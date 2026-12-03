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
  var backs = 0, armed = false;
  $("startBack").addEventListener("click", function () {
    if (!armed) { history.pushState({ pacely: 1 }, ""); armed = true; }
    $("backOut").textContent = "始めました。スマホの「戻る」を押してください";
  });
  window.addEventListener("popstate", function () {
    if (!armed) return;
    backs++;
    history.pushState({ pacely: 1 }, "");
    $("backOut").textContent = "「戻る」を受け取りました（" + backs + " 回）。本物ではここで一時停止にします";
  });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
