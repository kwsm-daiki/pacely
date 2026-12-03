// Pacely の Service Worker（試しの版）。キャッシュの名前は必ず "pacely-" で始め、自分のものだけ消す
"use strict";
var VERSION = "t3";
var CACHE = "pacely-" + VERSION;
var FILES = ["./", "index.html", "trial.js?v=t3", "trial.css?v=t3", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) { return c.add(new Request(f, { cache: "reload" })); }));
  }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.startsWith("pacely-") && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }));
});

function timeout(ms) { return new Promise(function (_, rej) { setTimeout(rej, ms); }); }

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith(Promise.race([fetch(req.url, { cache: "no-cache" }), timeout(3000)]).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put("./", copy); });
      return res;
    }).catch(function () { return caches.match("./"); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) { return hit || fetch(req); }));
});
