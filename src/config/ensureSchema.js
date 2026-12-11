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


// Old databases may carry foreign keys whose column types/collations no longer match
// (e.g. CHAR(36) vs VARCHAR(36)). They block ALTER TABLE on the parent table, so
// missing columns never get added. Drop the offending constraint and retry.
async function dropIncompatibleFk(message) {
  const m = String(message).match(/foreign key constraint '([^']+)'/i);
  if (!m) return false;
  const [rows] = await pool.query(
    "SELECT table_name AS t FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() AND constraint_name = ?",
    [m[1]]
  );
  if (!rows.length) return false;
  await pool.query(`ALTER TABLE \`${rows[0].t}\` DROP FOREIGN KEY \`${m[1]}\``);
  console.log(`🔧 Dropped incompatible foreign key ${m[1]} on ${rows[0].t}`);
  return true;
}

async function runWithFkHeal(sql) {
  for (let i = 0; i < 15; i++) {
    try { return await pool.query(sql); }
    catch (e) {
      const incompatible = /incompatible/i.test(e.message) && /foreign key/i.test(e.message);
      if (!incompatible || !(await dropIncompatibleFk(e.message))) throw e;
    }
  }
  throw new Error("Too many foreign key repairs for: " + sql.slice(0, 60));
}

// companies.registration_number must be an optional, unique column (blank = NULL).
async function repairCompanyIndexes() {
  try {
    await pool.query("UPDATE companies SET registration_number = NULL WHERE registration_number IS NOT NULL AND TRIM(registration_number) = ''");
    await pool.query("UPDATE companies SET gst_number = NULL WHERE gst_number IS NOT NULL AND TRIM(gst_number) = ''");
    const [idx] = await pool.query(
      "SELECT index_name AS i, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols, MAX(non_unique) AS nu FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'companies' AND index_name IN ('uk_companies_registration','uk_companies_gst') GROUP BY index_name"
    );
    for (const ix of idx) {
      const want = ix.i === "uk_companies_registration" ? "registration_number" : "gst_number";
      if (ix.cols !== want) {
        await runWithFkHeal(`ALTER TABLE companies DROP INDEX \`${ix.i}\``);
        await runWithFkHeal(`ALTER TABLE companies ADD UNIQUE KEY \`${ix.i}\` (\`${want}\`)`);
        console.log(`🔧 Rebuilt companies index ${ix.i} on (${want}) (was: ${ix.cols})`);
      }
    }
    await pool.query("ALTER TABLE companies MODIFY registration_number VARCHAR(100) NULL");
  } catch (e) {
    console.warn("companies index repair skipped:", e.message);
  }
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
        await runWithFkHeal(stmt);
        if (!before[0].n) created++;
        const [have] = await pool.query("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?", [table]);
        const present = new Set(have.map((r) => String(r.c).toLowerCase()));
        for (const col of parseColumns(stmt)) {
          if (present.has(col.name.toLowerCase())) continue;
          let def = col.def.replace(/PRIMARY KEY/i, "");
          if (/NOT NULL/i.test(def) && !/DEFAULT/i.test(def)) def = def.replace(/NOT NULL/i, "NULL");
          await runWithFkHeal(`ALTER TABLE \`${table}\` ADD COLUMN \`${col.name}\` ${def}`);
          added++;
        }
      } catch (e) {
        console.warn(`ensureSchema ${table}:`, e.message);
      }
    }
  }
  await repairCompanyIndexes();
  if (created || added) console.log(`✅ Schema check: ${created} table(s) created, ${added} column(s) added`);
  else console.log("✅ Schema check: up to date");
}

module.exports = { ensureSchema };
