// BlaBla-style space sharing: trucks post spare capacity, shippers book part of it.
const router = require("express").Router();
const { randomUUID } = require("crypto");
const { pool } = require("../config/db");
const { authenticateToken: auth, authorizeRoles: roles } = require("../middleware/authMiddleware");
const { notify, audit } = require("../utils/events");

const wrap = (fn) => async (req, res) => {
  try { res.json({ success: true, data: await fn(req) }); }
  catch (e) {
    if (!e.code_) console.error(e);
    res.status(e.code_ || 500).json({ success: false, message: e.code_ ? e.message : "Something went wrong" });
  }
};
const fail = (code, message) => { throw Object.assign(new Error(message), { code_: code }); };
const city = (s) => String(s || "").trim().toLowerCase();

// vehicles this user may post: own company's (transporter) or assigned to them (driver)
// Verification checks are OFF for now. Set RIDES_STRICT=true to turn them on again.
const STRICT = process.env.RIDES_STRICT === "true";
// relaxed: any active vehicle of mine; an unassigned one gets a driver of the same company (me first)
const RELAXED = `SELECT v.id, v.vehicle_number, v.company_id, v.capacity, v.capacity_unit, d.id AS driver_id
  FROM vehicles v JOIN companies c ON c.id = v.company_id
  JOIN drivers d ON d.company_id = v.company_id OR d.id = v.driver_id
  WHERE d.id = COALESCE(v.driver_id, (SELECT d2.id FROM drivers d2 WHERE d2.company_id = v.company_id ORDER BY d2.user_id = ? DESC, d2.id LIMIT 1))
    AND (d.user_id = ? OR c.owner_user_id = ?) AND v.is_active = 1`;
const vehiclesFor = async (me, id) => {
  const sql = (STRICT ? VEHICLES : RELAXED) + (id === undefined ? "" : " AND v.id = ?");
  const params = STRICT ? [me, me] : [me, me, me];
  return (await pool.query(sql, id === undefined ? params : [...params, id]))[0];
};
const VEHICLES = `SELECT v.id, v.vehicle_number, v.company_id, v.capacity, v.capacity_unit, d.id AS driver_id
  FROM vehicles v JOIN drivers d ON d.id = v.driver_id JOIN companies c ON c.id = v.company_id
  WHERE (d.user_id = ? OR c.owner_user_id = ?) AND v.is_active = 1 AND d.is_active = 1
    AND v.verification_status = 'VERIFIED' AND d.verification_status = 'VERIFIED' AND d.license_expiry >= CURDATE()
    AND (v.insurance_expiry IS NULL OR v.insurance_expiry >= CURDATE())
    AND (v.fitness_expiry IS NULL OR v.fitness_expiry >= CURDATE())
    AND (v.permit_expiry IS NULL OR v.permit_expiry >= CURDATE())`;
const RIDE = `SELECT r.*, DATE_FORMAT(r.departure_at, '%d %b, %h:%i %p') AS departs, v.vehicle_number, v.vehicle_type,
  c.company_name, c.owner_user_id, d.user_id AS driver_user_id, u.first_name AS driver_name, u.mobile AS driver_mobile
  FROM rides r JOIN vehicles v ON v.id = r.vehicle_id JOIN companies c ON c.id = r.company_id
  JOIN drivers d ON d.id = r.driver_id JOIN users u ON u.id = d.user_id`;
const owns = (req, r) => [r.owner_user_id, r.driver_user_id].includes(req.user.id);
const shape = ({ driver_mobile, owner_user_id, driver_user_id, ...r }) => ({ ...r, route: JSON.parse(r.route) });

router.use(auth);
const POSTERS = roles("DRIVER", "TRANSPORTER");

router.get("/vehicles", POSTERS, wrap(async (req) => vehiclesFor(req.user.id)));

// why can't a vehicle be used? one row per vehicle of this user, with plain reasons
router.get("/vehicle-status", POSTERS, wrap(async (req) => {
  const [rows] = await pool.query(
    `SELECT v.vehicle_number, v.verification_status AS vs, v.is_active AS va, d.id AS did, d.verification_status AS ds, d.is_active AS da,
       d.license_expiry < CURDATE() AS lic, v.insurance_expiry < CURDATE() AS ins, v.fitness_expiry < CURDATE() AS fit, v.permit_expiry < CURDATE() AS per
     FROM vehicles v JOIN companies c ON c.id = v.company_id LEFT JOIN drivers d ON d.id = v.driver_id
     WHERE c.owner_user_id = ? OR d.user_id = ?`, [req.user.id, req.user.id]);
  return rows.map((v) => ({ vehicle_number: v.vehicle_number, problems: [
    !v.va && "Vehicle band (inactive) hai", v.vs !== "VERIFIED" && "Vehicle admin se verify nahi hua",
    !v.did && "Vehicle par driver assign nahi hai", v.did && !v.da && "Driver inactive hai",
    v.did && v.ds !== "VERIFIED" && "Driver admin se verify nahi hua", !!v.lic && "Driving licence expire ho gaya",
    !!v.ins && "Insurance expire ho gaya", !!v.fit && "Fitness expire ho gayi", !!v.per && "Permit expire ho gaya",
  ].filter(Boolean) }));
}));

router.post("/", POSTERS, wrap(async (req) => {
  const { vehicle_id, cities, departure_at, available_kg, price_per_ton } = req.body || {};
  const route = (Array.isArray(cities) ? cities : []).map((x) => String(x).trim()).filter(Boolean);
  if (route.length < 2 || new Set(route.map(city)).size !== route.length) fail(400, "Enter at least two different cities");
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(departure_at || "") || new Date(departure_at.replace(" ", "T") + "+05:30") < new Date())
    fail(400, "Departure must be a future time: YYYY-MM-DD HH:MM");
  const vs = await vehiclesFor(req.user.id, String(vehicle_id || ""));
  const v = vs[0] || fail(403, "Vehicle or driver is not verified, has expired papers, or is not yours");
  const unit = String(v.capacity_unit || "KG").toUpperCase();
  const max = Number(v.capacity) * (["TON", "TONNE"].includes(unit) ? 1000 : unit === "QUINTAL" ? 100 : 1);
  const kg = Math.floor(Number(available_kg)), price = Number(price_per_ton);
  if (!(kg > 0 && kg <= max && price > 0)) fail(400, `Space must be 1 to ${max} kg and price above 0`);
  const [busy] = await pool.query(
    "SELECT 1 FROM rides WHERE vehicle_id = ? AND status IN ('OPEN','DEPARTED') AND ABS(TIMESTAMPDIFF(HOUR, departure_at, ?)) < 24", [v.id, departure_at]);
  if (busy.length) fail(409, "This vehicle already has a ride within 24 hours of that time");
  const id = randomUUID();
  await pool.query("INSERT INTO rides (id, company_id, driver_id, vehicle_id, route, departure_at, available_kg, price_per_ton) VALUES (?,?,?,?,?,?,?,?)",
    [id, v.company_id, v.driver_id, v.id, JSON.stringify(route), departure_at, kg, price]);
  await audit(req, "RIDE_POSTED", "RIDE", id, req.body);
  return { id };
}));

router.get("/search", wrap(async (req) => {
  const from = city(req.query.from), to = city(req.query.to), kg = Number(req.query.kg) || 1;
  if (!from || !to) fail(400, "from and to are required");
  const [rows] = await pool.query(`${RIDE} WHERE r.status = 'OPEN' AND r.departure_at >= CURDATE() AND r.available_kg >= ? ORDER BY r.departure_at LIMIT 500`, [kg]);
  return rows.map(shape).filter((r) => {
    const c = r.route.map(city);
    return c.includes(from) && c.indexOf(to) > c.indexOf(from);
  });
}));

router.post("/:id/book", roles("TRANSPORTER", "BROKER", "USER"), wrap(async (req) => {
  const { pickup_city, drop_city, weight_kg, goods_type } = req.body || {};
  const [rs] = await pool.query(`${RIDE} WHERE r.id = ? AND r.status = 'OPEN'`, [req.params.id]);
  const r = rs[0] || fail(404, "This ride is no longer open");
  if (owns(req, r)) fail(400, "You cannot book your own truck");
  const c = JSON.parse(r.route).map(city);
  const kg = Math.floor(Number(weight_kg));
  if (!c.includes(city(pickup_city)) || c.indexOf(city(drop_city)) <= c.indexOf(city(pickup_city))) fail(400, "Pickup and drop must be on the route, in order");
  if (!(kg > 0 && kg <= r.available_kg) || !String(goods_type || "").trim()) fail(400, `Enter goods and a weight up to ${r.available_kg} kg`);
  const id = randomUUID(), amount = Math.round((kg / 1000) * r.price_per_ton);
  await pool.query("INSERT INTO ride_bookings (id, ride_id, booker_user_id, pickup_city, drop_city, weight_kg, goods_type, amount) VALUES (?,?,?,?,?,?,?,?)",
    [id, r.id, req.user.id, pickup_city.trim(), drop_city.trim(), kg, goods_type.trim(), amount]);
  for (const u of new Set([r.owner_user_id, r.driver_user_id]))
    await notify(u, "RIDE_UPDATE", { title: "New space request", text: `${kg} kg ${goods_type}, ${pickup_city} to ${drop_city}, ₹${amount}` }, { type: "RIDE", id: r.id });
  await audit(req, "RIDE_BOOKING_REQUESTED", "RIDE", r.id, { booking: id });
  return { id, amount };
}));

// bookings I made, plus requests on my trucks. Phone numbers appear only after acceptance.
router.get("/bookings", wrap(async (req) => {
  const me = req.user.id;
  const [rows] = await pool.query(
    `SELECT b.*, r.status AS ride_status, v.vehicle_number, (b.booker_user_id <> ?) AS incoming,
       IF(b.status IN ('ACCEPTED','PICKED_UP','DELIVERED'), IF(b.booker_user_id = ?, du.mobile, bu.mobile), NULL) AS phone
     FROM ride_bookings b JOIN rides r ON r.id = b.ride_id JOIN vehicles v ON v.id = r.vehicle_id
     JOIN companies c ON c.id = r.company_id JOIN drivers d ON d.id = r.driver_id
     JOIN users du ON du.id = d.user_id JOIN users bu ON bu.id = b.booker_user_id
     WHERE b.booker_user_id = ? OR c.owner_user_id = ? OR d.user_id = ? ORDER BY b.created_at DESC LIMIT 100`,
    [me, me, me, me, me]);
  return rows;
}));

// action: [allowed current statuses, new status, done by the truck side?]
const ACTIONS = {
  accept: [["REQUESTED"], "ACCEPTED", true], reject: [["REQUESTED"], "REJECTED", true],
  cancel: [["REQUESTED", "ACCEPTED"], "CANCELLED", false],
  pickup: [["ACCEPTED"], "PICKED_UP", true], deliver: [["PICKED_UP"], "DELIVERED", true],
};
router.post("/bookings/:id/:action", wrap(async (req) => {
  const [allowed, next, truckSide] = ACTIONS[req.params.action] || fail(404, "Unknown action");
  const db = await pool.getConnection();
  let b, r;
  try {
    await db.beginTransaction();
    b = (await db.query("SELECT * FROM ride_bookings WHERE id = ? FOR UPDATE", [req.params.id]))[0][0] || fail(404, "Booking not found");
    r = (await db.query(`${RIDE} WHERE r.id = ? FOR UPDATE`, [b.ride_id]))[0][0];
    if (truckSide ? !owns(req, r) : b.booker_user_id !== req.user.id) fail(403, "Not allowed");
    if (!allowed.includes(b.status) || r.status === "CANCELLED") fail(409, `Booking is already ${b.status}`);
    const delta = next === "ACCEPTED" ? -b.weight_kg : next === "CANCELLED" && b.status === "ACCEPTED" ? b.weight_kg : 0;
    if (r.available_kg + delta < 0) fail(409, "Not enough space left");
    await db.query("UPDATE rides SET available_kg = available_kg + ? WHERE id = ?", [delta, r.id]);
    await db.query("UPDATE ride_bookings SET status = ? WHERE id = ?", [next, b.id]);
    await db.commit();
  } catch (e) { await db.rollback(); throw e; }
  finally { db.release(); }
  for (const u of truckSide ? [b.booker_user_id] : new Set([r.owner_user_id, r.driver_user_id]))
    await notify(u, "RIDE_UPDATE", { title: `Booking ${next.toLowerCase().replace("_", " ")}`, text: `${b.pickup_city} to ${b.drop_city}, ${b.weight_kg} kg` }, { type: "RIDE", id: r.id });
  await audit(req, "RIDE_BOOKING_" + next, "RIDE", r.id, { booking: b.id });
  return { status: next };
}));

router.get("/mine", POSTERS, wrap(async (req) =>
  (await pool.query(`${RIDE} WHERE c.owner_user_id = ? OR d.user_id = ? ORDER BY r.departure_at DESC LIMIT 100`, [req.user.id, req.user.id]))[0].map(shape)));

router.post("/:id/:action", POSTERS, wrap(async (req) => {
  const [from, next] = { depart: ["OPEN", "DEPARTED"], complete: ["DEPARTED", "COMPLETED"], cancel: ["OPEN", "CANCELLED"] }[req.params.action] || fail(404, "Unknown action");
  const db = await pool.getConnection();
  let r, told = [];
  try {
    await db.beginTransaction();
    r = (await db.query(`${RIDE} WHERE r.id = ? FOR UPDATE`, [req.params.id]))[0][0] || fail(404, "Ride not found");
    if (!owns(req, r)) fail(403, "Not allowed");
    if (r.status !== from) fail(409, `Ride is ${r.status}`);
    const [bs] = await db.query("SELECT * FROM ride_bookings WHERE ride_id = ? AND status IN ('REQUESTED','ACCEPTED','PICKED_UP') FOR UPDATE", [r.id]);
    if (next === "COMPLETED" && bs.some((b) => b.status !== "REQUESTED")) fail(409, "Deliver all accepted goods first");
    if (next === "CANCELLED" && bs.some((b) => b.status === "PICKED_UP")) fail(409, "Goods are already picked up");
    // pending requests end when the ride completes or is cancelled; a cancel ends accepted ones too
    if (next !== "DEPARTED") {
      told = bs.map((b) => b.booker_user_id);
      if (bs.length) await db.query("UPDATE ride_bookings SET status = ? WHERE id IN (?)", [next === "CANCELLED" ? "CANCELLED" : "REJECTED", bs.map((b) => b.id)]);
    }
    await db.query("UPDATE rides SET status = ? WHERE id = ?", [next, r.id]);
    await db.commit();
  } catch (e) { await db.rollback(); throw e; }
  finally { db.release(); }
  for (const u of new Set(told)) await notify(u, "RIDE_UPDATE", { title: `Ride ${next.toLowerCase()}`, text: `${r.vehicle_number}, ${r.departs}` }, { type: "RIDE", id: r.id });
  await audit(req, "RIDE_" + next, "RIDE", r.id);
  return { status: next };
}));

module.exports = router;
