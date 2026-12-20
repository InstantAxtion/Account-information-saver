import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("personal vault migration preserves owner sync and rejects other users", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const owner = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const schema = readFileSync("supabase/schema.sql", "utf8");
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${owner}'), ('${other}');
    create function auth.uid() returns uuid language sql stable as
      $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
    create publication supabase_realtime;
  `);
  await assert.rejects(db.exec(schema), /uuid/i);
  await db.exec("rollback");
  const migration = schema.replace("REPLACE_WITH_AUTH_USER_UUID", owner);
  await db.exec(migration);
  await db.exec(`
    set role authenticated;
    set request.jwt.claim.sub = '${owner}';
    insert into vault_keys(salt,iterations,key_iv,key_ct) values ('salt',600000,'iv','ct');
    insert into vault_items(id,iv,ct) values ('${owner}','iv','ct');
    reset role;
  `);
  await db.exec(migration);
  await db.exec(`
    set role authenticated;
    update vault_keys set key_ct = 'changed';
    insert into vault_items(id,removed) values ('${owner}',true)
      on conflict(id) do update set removed = excluded.removed;
  `);
  assert.deepEqual((await db.query('select key_ct, removed from vault_keys, vault_items')).rows,
    [{key_ct: "changed", removed: true}]);
  const denied = sql => assert.rejects(db.query(sql), {code: "42501"});
  await denied(`update vault_items set user_id = '${other}'`);
  await db.exec(`set request.jwt.claim.sub = '${other}'`);
  await denied("insert into vault_keys(salt,iterations,key_iv,key_ct) values ('s',1,'i','c')");
  await denied(`insert into vault_items(id) values ('${other}')`);
  for (const table of ["vault_items", "vault_keys"]) {
    assert.equal((await db.query("select * from " + table)).rows.length, 0);
    assert.equal((await db.query("update " + table + " set user_id=user_id")).affectedRows, 0);
    await denied("delete from " + table);
  }
  await db.exec("set role anon");
  await denied("select * from vault_keys");
  await denied("select * from vault_items");
});
