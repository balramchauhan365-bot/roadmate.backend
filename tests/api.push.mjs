// Needs the server started with EXPO_PUSH_URL=http://127.0.0.1:5055/send (this script runs that mock) and VAPID keys set.
import http from "node:http";
const B = process.env.API_URL || "http://localhost:5000/api/v1";
const seen = []; let pass = 0; const fail = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    const msgs = JSON.parse(body || "[]"); seen.push(...msgs);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ data: msgs.map((m) => m.to.includes("DEAD") ? { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "x" }) }));
  });
}).listen(5055);
const tok = {};
async function call(who, method, path, body) { const h = {}; if (tok[who]) h.Authorization = "Bearer " + tok[who]; let p; if (body !== undefined) { h["Content-Type"] = "application/json"; p = JSON.stringify(body); } const r = await fetch(B + path, { method, headers: h, body: p }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; }
const chk = (n, ok, extra = "") => { if (ok) pass++; else fail.push(n + " " + extra); };
const run = Date.now().toString().slice(-6); const mob = (n) => `6${n}${run}`.padEnd(10, "0").slice(0, 10);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let r = await call("a", "POST", "/auth/login", { mobile: process.env.ADMIN_MOBILE || "9000000001", password: process.env.ADMIN_PASSWORD || "AdminPass12345!" }); tok.a = r.j?.token;
r = await call("t", "POST", "/auth/register", { role: "TRANSPORTER", first_name: "Push", mobile: mob(1), password: "Passw0rd!234" }); tok.t = r.j?.token;
r = await call("o", "POST", "/auth/register", { role: "TRANSPORTER", first_name: "Other", mobile: mob(2), password: "Passw0rd!234" }); tok.o = r.j?.token;
r = await call("t", "POST", "/companies", { company_name: "Push Co", company_type: "TRANSPORTER", city: "Jaipur" }); const comp = r.j?.data?.id;

r = await call("t", "POST", "/notifications/push-token", { token: "not-a-token" }); chk("bad token rejected", r.s === 400);
r = await call("t", "POST", "/notifications/push-token", { token: "ExponentPushToken[LIVE" + run + "]", platform: "android", device_name: "Test phone" }); chk("register token", r.s === 200, JSON.stringify(r.j));
r = await call("t", "POST", "/notifications/push-token", { token: "ExponentPushToken[DEAD" + run + "]", platform: "ios" }); chk("register 2nd token", r.s === 200);
r = await call("t", "POST", "/notifications/push-token", { token: "ExponentPushToken[LIVE" + run + "]", platform: "android" }); chk("same token again is ok (no duplicate)", r.s === 200);
r = await call("t", "POST", "/notifications/test-push"); chk("test-push counts 2 app devices", r.j?.data?.app_devices === 2, JSON.stringify(r.j));
await wait(300);
chk("test push reached Expo mock", seen.some((m) => m.to.includes("LIVE" + run) && m.title === "Roadmate test"), JSON.stringify(seen).slice(0, 200));
r = await call("t", "POST", "/notifications/test-push"); chk("dead token removed after DeviceNotRegistered", r.j?.data?.app_devices === 1, JSON.stringify(r.j));

// a real event: admin verifies the company -> owner gets a push
seen.length = 0;
r = await call("a", "PATCH", "/admin/companies/" + comp + "/verify", { verification_status: "VERIFIED" }); chk("admin verifies company", r.s === 200, JSON.stringify(r.j));
await wait(700);
const m = seen.find((x) => x.to.includes("LIVE" + run));
chk("verification event pushed to the phone", Boolean(m) && /Verification/i.test(m.title), JSON.stringify(seen).slice(0, 250));
chk("push has sound, high priority and data", m && m.sound === "default" && m.priority === "high" && m.data?.type === "VERIFICATION");
r = await call("t", "GET", "/notifications"); chk("same event is also in the in-app list", (r.j?.data || []).some((n) => n.notification_type === "VERIFICATION"));

// privacy: another user cannot remove my token
await call("o", "DELETE", "/notifications/push-token", { token: "ExponentPushToken[LIVE" + run + "]" });
r = await call("t", "POST", "/notifications/test-push"); chk("other user cannot delete my token", r.j?.data?.app_devices === 1, JSON.stringify(r.j));
chk("push tokens are not mixed between users", (await call("o", "POST", "/notifications/test-push")).j?.data?.app_devices === 0);
r = await call("t", "DELETE", "/notifications/push-token", { token: "ExponentPushToken[LIVE" + run + "]" }); chk("owner removes token (logout)", r.s === 200);
r = await call("t", "POST", "/notifications/test-push"); chk("no devices after removal", r.j?.data?.app_devices === 0);
r = await fetch(B + "/notifications/push-token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); chk("push-token needs login", r.status === 401);

// website push
r = await call("t", "GET", "/notifications/web-push/key"); chk("web push key available", r.j?.data?.enabled === true && String(r.j?.data?.public_key || "").length > 60, JSON.stringify(r.j));
r = await call("t", "POST", "/notifications/web-push/subscribe", { subscription: { endpoint: "http://insecure.example/x", keys: { p256dh: "a", auth: "b" } } }); chk("non-https endpoint rejected", r.s === 400);
r = await call("t", "POST", "/notifications/web-push/subscribe", { subscription: { endpoint: "https://push.example.invalid/abc" + run, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } } }); chk("web subscription saved", r.s === 200, JSON.stringify(r.j));
r = await call("t", "POST", "/notifications/web-push/subscribe", { subscription: { endpoint: "https://push.example.invalid/abc" + run, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } } }); chk("same subscription again is ok", r.s === 200);
r = await call("t", "POST", "/notifications/test-push"); chk("test-push counts 1 browser device and never crashes on unreachable endpoint", r.s === 200 && r.j?.data?.browser_devices === 1, JSON.stringify(r.j));
r = await call("t", "POST", "/notifications/web-push/unsubscribe", { endpoint: "https://push.example.invalid/abc" + run }); chk("unsubscribe", r.s === 200);
r = await call("t", "POST", "/notifications/test-push"); chk("no browser devices after unsubscribe", r.j?.data?.browser_devices === 0);
console.log("PASS", pass, "FAIL", fail.length); fail.forEach((f) => console.log(" x", f));
mock.close(); process.exit(0);
