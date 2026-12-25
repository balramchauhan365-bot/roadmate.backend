// Self-healing schema: on every start, creates missing tables and adds missing
// columns defined in migrations/*.sql. It never drops or rewrites existing data.
const fs = require("fs");
const path = require("path");
const { pool } = require("./db");

const DIR = path.join(__dirname, "..", "..", "migrations");
const SKIP = /^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT|FOREIGN|FULLTEXT)\b/i;

function splitStatements(sql) {
  return sql.replace(/--.*$/gm, "").split(/;\s*(?:\r?\n|$)/).map((s) => s.trim()).filter(Boolean);
}

function parseColumns(stmt) {
  const open = stmt.indexOf("(");
  const close = stmt.lastIndexOf(")");
  const body = stmt.slice(open + 1, close);
  const cols = [];
  for (const raw of body.split(/,\s*(?:\r?\n)/)) {
    const line = raw.trim().replace(/,$/, "");
    if (!line || SKIP.test(line)) continue;
    const m = line.match(/^`?([a-z_][a-z0-9_]*)`?\s+(.+)$/i);
    if (m) cols.push({ name: m[1], def: m[2] });
  }
  return cols;
}

async function ensureSchema() {
  if (!fs.existsSync(DIR)) return;
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
  let created = 0, added = 0;
  for (const file of files) {
    const statements = splitStatements(fs.readFileSync(path.join(DIR, file), "utf8"));
    for (const stmt of statements) {
      const t = stmt.match(/^CREATE TABLE IF NOT EXISTS\s+`?([a-z_0-9]+)`?/i);
      if (!t) {
        // allow plain idempotent INSERT IGNORE seed statements
        if (/^INSERT IGNORE/i.test(stmt)) { try { await pool.query(stmt); } catch (e) { console.warn("seed skipped:", e.message); } }
        continue;
      }
      const table = t[1];
      try {
        const [before] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?", [table]);
        await pool.query(stmt);
        if (!before[0].n) created++;
        const [have] = await pool.query("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?", [table]);
        const present = new Set(have.map((r) => String(r.c).toLowerCase()));
        for (const col of parseColumns(stmt)) {
          if (present.has(col.name.toLowerCase())) continue;
          let def = col.def.replace(/PRIMARY KEY/i, "");
          if (/NOT NULL/i.test(def) && !/DEFAULT/i.test(def)) def = def.replace(/NOT NULL/i, "NULL");
          await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col.name}\` ${def}`);
          added++;
        }
      } catch (e) {
        console.warn(`ensureSchema ${table}:`, e.message);
      }
    }
  }
  // allow the new USER role on older databases where users.role is an ENUM
  try {
    const [[col]] = await pool.query("SELECT column_type AS t FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role'");
    console.log("users.role type:", col && String(col.t));
    if (col && /^enum/i.test(String(col.t))) {
      await pool.query("ALTER TABLE users MODIFY COLUMN role VARCHAR(20) NOT NULL");
      console.log("users.role changed to VARCHAR(20)");
    }
  } catch (e) { console.warn("users.role fix:", e.message); }

  if (created || added) console.log(`✅ Schema check: ${created} table(s) created, ${added} column(s) added`);
  else console.log("✅ Schema check: up to date");
}

module.exports = { ensureSchema };
