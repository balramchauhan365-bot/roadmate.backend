// Sends a push to every device a user has registered:
//  - phones running the mobile app (Expo push service)
//  - browsers / the installed website (Web Push, works on Android Chrome and iPhone 16.4+ Home Screen app)
// Always fire-and-forget: a push problem must never break the request that caused it.
const crypto = require("crypto");
const { pool } = require("../config/db");

const EXPO_URL = process.env.EXPO_PUSH_URL || "https://exp.host/--/api/v2/push/send";
let webpush = null;
let webReady = false;

function initWebPush() {
  try {
    const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return false;
    webpush = require("web-push");
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@roadmate.app", pub, priv);
    webReady = true;
  } catch (e) {
    console.warn("Web push disabled:", e.message);
  }
  return webReady;
}
initWebPush();

const isExpoToken = (t) => /^Expo(nent)?PushToken\[.+\]$/.test(String(t || ""));
const hashEndpoint = (e) => crypto.createHash("sha256").update(String(e)).digest("hex");

async function sendExpo(tokens, payload, ticketIds = []) {
  if (!tokens.length) return 0;
  const messages = tokens.map((t) => ({
    to: t.token, title: payload.title, body: payload.body, data: payload.data || {},
    sound: "default", priority: "high", channelId: "default",
  }));
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetch(EXPO_URL, { method: "POST", headers, body: JSON.stringify(chunk) });
      const json = await res.json().catch(() => ({}));
      const tickets = Array.isArray(json.data) ? json.data : [];
      for (let k = 0; k < tickets.length; k++) {
        if (tickets[k].status === "ok") { sent++; if (tickets[k].id) ticketIds.push(tickets[k].id); }
        else if (tickets[k].details && tickets[k].details.error === "DeviceNotRegistered") {
          await pool.query("DELETE FROM push_tokens WHERE token = ?", [chunk[k].to]).catch(() => {});
        } else console.warn("Expo push error:", tickets[k].message || tickets[k].details);
      }
    } catch (e) {
      console.warn("Expo push request failed:", e.message);
    }
  }
  return sent;
}

async function sendWeb(subs, payload) {
  if (!webReady || !subs.length) return 0;
  let sent = 0;
  const body = JSON.stringify({ title: payload.title, body: payload.body, data: payload.data || {} });
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await pool.query("DELETE FROM web_push_subscriptions WHERE endpoint_hash = ?", [hashEndpoint(s.endpoint)]).catch(() => {});
      else console.warn("Web push failed:", e.statusCode || e.message);
    }
  }));
  return sent;
}

async function sendPushToUser(userId, payload) {
  const out = { expo: 0, web: 0, ticket_ids: [] };
  try {
    if (!userId) return out;
    const [tokens] = await pool.query("SELECT token FROM push_tokens WHERE user_id = ?", [userId]);
    const [subs] = await pool.query("SELECT endpoint, p256dh, auth FROM web_push_subscriptions WHERE user_id = ?", [userId]);
    out.expo = await sendExpo(tokens.filter((t) => isExpoToken(t.token)), payload, out.ticket_ids);
    out.web = await sendWeb(subs, payload);
  } catch (e) {
    console.warn("sendPushToUser failed:", e.message);
  }
  return out;
}

// Expo tells us LATER (a few seconds) whether Google (FCM) really accepted the message.
// A missing/wrong Firebase key shows up only here, so the test button checks it.
async function checkReceipts(ids) {
  try {
    if (!ids || !ids.length) return { checked: 0, errors: [] };
    const url = EXPO_URL.replace(/\/send$/, "/getReceipts");
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ ids }), signal: AbortSignal.timeout(8000) });
    const json = await res.json().catch(() => ({}));
    const data = json.data || {};
    const errors = [];
    for (const id of Object.keys(data)) {
      if (data[id].status === "error") errors.push({ error: data[id].details?.error || "error", message: data[id].message || "" });
    }
    return { checked: Object.keys(data).length, errors };
  } catch (e) {
    return { checked: 0, errors: [], note: e.message };
  }
}

module.exports = { checkReceipts, sendPushToUser, isExpoToken, hashEndpoint, webPushEnabled: () => webReady };
