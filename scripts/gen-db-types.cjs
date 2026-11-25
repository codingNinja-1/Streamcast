// Rebuild src/integrations/supabase/types.ts from the live database.
//
//   node --env-file=.env scripts/gen-db-types.cjs
//
// Tables, columns, nullability and function arguments come from the
// PostgREST OpenAPI spec (read with SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY);
// function return types come from supabase/migrations. Run it after any
// database change, then type-check. It needs no database password or
// Supabase access token, unlike `supabase gen types`.
const fs = require("fs");
const path = require("path");

async function main() {
const repo = path.resolve(__dirname, "..");
const url = process.env.SUPABASE_URL;
const keyEnv = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !keyEnv) throw new Error("Run with --env-file=.env (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)");
const res = await fetch(`${url}/rest/v1/`, {
  headers: { apikey: keyEnv, Authorization: `Bearer ${keyEnv}`, Accept: "application/openapi+json" },
});
if (!res.ok) throw new Error(`Spec request failed: ${res.status}`);
const spec = await res.json();
const migDir = path.join(repo, "supabase/migrations");
const sql = fs
  .readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()
  .map((f) => fs.readFileSync(path.join(migDir, f), "utf8"))
  .join("\n")
  .replace(/--[^\n]*/g, "");

const ENUMS = {};
const scalar = (fmt) => {
  fmt = (fmt || "").replace(/^public\./, "").toLowerCase().trim();
  if (ENUMS[fmt]) return `Database["public"]["Enums"]["${fmt}"]`;
  if (/\[\]$/.test(fmt)) return `${scalar(fmt.slice(0, -2))}[]`;
  if (/^(int|integer|bigint|smallint|numeric|real|double precision|float\d?|int\d)/.test(fmt)) return "number";
  if (/^bool/.test(fmt)) return "boolean";
  if (/^jsonb?$/.test(fmt)) return "Json";
  return "string";
};

// Enums from the spec.
for (const d of Object.values(spec.definitions))
  for (const p of Object.values(d.properties))
    if (p.enum && p.format) ENUMS[p.format.replace(/^public\./, "")] = p.enum;
for (const m of sql.matchAll(/create\s+type\s+(?:public\.)?(\w+)\s+as\s+enum\s*\(([^)]*)\)/gi))
  ENUMS[m[1].toLowerCase()] ??= [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]);

const balanced = (s, i) => { // s[i] === "(" -> index of matching ")"
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "(") depth++;
    else if (s[k] === ")" && --depth === 0) return k;
  }
  return -1;
};
const splitTop = (s) => {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
};
// Function return types from migrations (last definition wins).
const returnsOf = {};
for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?(\w+)"?\s*\(/gi)) {
  const argEnd = balanced(sql, m.index + m[0].length - 1);
  const rest = sql.slice(argEnd + 1, argEnd + 2000);
  const r = rest.match(/^\s*returns\s+(setof\s+)?/i);
  if (!r) continue;
  let after = rest.slice(r[0].length);
  let ts;
  if (/^table\s*\(/i.test(after)) {
    const open = after.indexOf("(");
    const cols = splitTop(after.slice(open + 1, balanced(after, open)));
    ts = "{\n" + cols.map((c) => {
      const [, n, ty] = c.trim().match(/^"?(\w+)"?\s+(.*)$/s);
      return `          ${n}: ${scalar(ty)}`;
    }).join("\n") + "\n        }[]";
  } else {
    const ty = after.match(/^([\w.]+(?:\s+(?:precision|varying|with time zone))?(?:\[\])?)/i)[1].toLowerCase();
    if (ty === "trigger") continue;
    const bare = ty.replace(/^public\./, "");
    if (ty === "void") ts = "undefined";
    else if (spec.definitions[bare]) ts = `Database["public"]["Tables"]["${bare}"]["Row"]`;
    else ts = scalar(ty);
    if (r[1]) ts += "[]";
  }
  returnsOf[m[1].toLowerCase()] = ts;
}

const typesPath = path.join(repo, "src/integrations/supabase/types.ts");
const old = fs.readFileSync(typesPath, "utf8");
const key = (k) => (/^[A-Za-z_]\w*$/.test(k) ? k : JSON.stringify(k));
const warnings = [];
let out = `export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
`;
for (const t of Object.keys(spec.definitions).sort()) {
  const d = spec.definitions[t];
  const req = new Set(d.required || []);
  const cols = Object.keys(d.properties).sort();
  const info = cols.map((c) => {
    const p = d.properties[c];
    const ty = p.enum ? scalar(p.format) : scalar(p.format || p.type);
    // PostgREST lists NOT NULL columns as "required"; a default makes a
    // column optional on insert.
    const nullable = !req.has(c);
    // An integer primary key without a default is an identity column.
    const identity = /<pk\/>/.test(p.description || "") && p.type === "integer";
    const optional = nullable || p.default !== undefined || identity;
    return { c, ty, nullable, optional, desc: p.description || "" };
  });
  const block = (name, f) =>
    `        ${name}: {\n` + info.map((i) => `          ${key(i.c)}${f(i)}`).join("\n") + `\n        }\n`;
  out += `      ${t}: {\n`;
  out += block("Row", (i) => `: ${i.ty}${i.nullable ? " | null" : ""}`);
  out += block("Insert", (i) => `${i.optional ? "?" : ""}: ${i.ty}${i.nullable ? " | null" : ""}`);
  out += block("Update", (i) => `?: ${i.ty}${i.nullable ? " | null" : ""}`);
  const rels = info.filter((i) => /<fk /.test(i.desc)).map((i) => {
    const [, rt, rc] = i.desc.match(/<fk table='(\w+)' column='(\w+)'/);
    const pkCols = info.filter((x) => /<pk\/>/.test(x.desc));
    const oneToOne = pkCols.length === 1 && pkCols[0].c === i.c;
    return `          {
            foreignKeyName: "${t}_${i.c}_fkey"
            columns: ["${i.c}"]
            isOneToOne: ${oneToOne}
            referencedRelation: "${rt}"
            referencedColumns: ["${rc}"]
          },`;
  });
  out += rels.length ? `        Relationships: [\n${rels.join("\n")}\n        ]\n` : `        Relationships: []\n`;
  out += `      }\n`;
}
out += `    }
    Views: {
      [_ in never]: never
    }
    Functions: {
`;
for (const p of Object.keys(spec.paths).filter((p) => p.startsWith("/rpc/")).sort()) {
  const name = p.slice(5);
  const op = spec.paths[p].post || spec.paths[p].get;
  const schema = (op.parameters || []).find((x) => x.in === "body")?.schema;
  const props = schema?.properties || {};
  const req = new Set(schema?.required || []);
  const args = Object.keys(props).sort();
  const argTs = args.length
    ? "{ " + args.map((a) => `${key(a)}${req.has(a) ? "" : "?"}: ${scalar(props[a].format || props[a].type)}`).join("; ") + " }"
    : "never";
  let ret = returnsOf[name.toLowerCase()];
  if (!ret) { ret = "Json"; warnings.push(`rpc ${name}: return type unknown, using Json`); }
  out += `      ${name}: {\n        Args: ${argTs}\n        Returns: ${ret}\n      }\n`;
}
out += `    }
    Enums: {
${Object.keys(ENUMS).sort().filter((e) => e !== "citext").map((e) => `      ${e}: ${ENUMS[e].map((v) => JSON.stringify(v)).join(" | ")}`).join("\n")}
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
`;
// The helper types at the bottom of the old file stay as they were.
out += "\n" + old.slice(old.indexOf("type DatabaseWithoutInternals"));
fs.writeFileSync(typesPath, out);
for (const w of warnings) console.warn("warn:", w);
console.log(`Wrote ${path.relative(repo, typesPath)}: ${Object.keys(spec.definitions).length} tables, ${Object.keys(spec.paths).filter((p) => p.startsWith("/rpc/")).length} functions.`);
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
