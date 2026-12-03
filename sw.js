// Pacely の Service Worker。キャッシュの名前は必ず "pacely-" で始め、古いものは自分のものだけ消す
// 中身を変えたら VERSION を上げ、index.html の ?v= と app.js の APP_VERSION もそろえる
"use strict";
var VERSION = "0.1.0";
var CACHE = "pacely-" + VERSION;
var FILES = [
  "./",
  "index.html",
  "style.css?v=" + VERSION,
  "calc.js?v=" + VERSION,
  "app.js?v=" + VERSION,
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(FILES.map(function (f) { return c.add(new Request(f, { cache: "reload" })); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.startsWith("pacely-") && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function timeout(ms) { return new Promise(function (_, rej) { setTimeout(function () { rej(new Error("timeout")); }, ms); }); }

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // targets.json はアプリが no-cache で読む。ここでは触らない
  if (url.pathname.endsWith("/targets.json")) return;

  // ページは network-first（3秒で打ち切り）。読めたらキャッシュに入れ直す（ほかのアプリに消されても戻るように）
  if (req.mode === "navigate") {
    e.respondWith(Promise.race([fetch(req.url, { cache: "no-cache" }), timeout(3000)]).then(function (res) {
      if (res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { return c.put("./", copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.open(CACHE).then(function (c) {
        return c.match("./").then(function (hit) { return hit || c.match("index.html"); });
      }).then(function (hit) { return hit || Response.error(); });
    }));
    return;
  }

  // ほかはキャッシュから。なければネットから取り、取れたら入れ直す
  e.respondWith(caches.match(req, { cacheName: CACHE }).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res.ok && url.pathname.indexOf("/sw.js") === -1) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { return c.put(req, copy); }).catch(function () {});
      }
      return res;
    });
  }));
});
