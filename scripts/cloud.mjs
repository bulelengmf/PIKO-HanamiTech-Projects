import { resolveProjectRef, validateTarget } from "./cloud-target.mjs";
import { readFile, readdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
const command = process.argv[2] ?? "verify";
function required(name) {
  const v = process.env[name];
  if (!v)
    throw new Error(
      `Konfigurasi ${name} belum tersedia (jangan cetak secret).`,
    );
  return v;
}
async function request(path, ref, init = {}) {
  const response = await fetch(`https://${ref}.supabase.co` + path, {
    ...init,
    headers: {
      apikey: required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
      ...init.headers,
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      `Supabase read/write gagal, HTTP ${response.status}; detail sensitif tidak dicetak.`,
    );
  return response.json();
}
async function verify() {
  const ref = resolveProjectRef(process.env);
  if (
    required("NEXT_PUBLIC_SUPABASE_URL") !== `https://${ref}.supabase.co` ||
    required("SUPABASE_PROJECT_REF") !== ref
  )
    throw new Error("Target Cloud tidak cocok.");
  if (
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(
      required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    )
  )
    throw new Error(
      "Konfigurasi publishable key tidak sah; jangan gunakan admin key pada field publik.",
    );
  const params = validateTarget(process.env);
  const settings = await request("/auth/v1/settings", ref);
  if (settings.disable_signup !== true)
    throw new Error(
      "Public signup belum terbukti ditutup. Perubahan Auth Cloud ditahan.",
    );
  const { Client } = await import("pg");

  const db = new Client(params);
  await db.connect();
  const result = await db.query(
    "select current_database() as database, current_user as actor",
  );
  if (
    result.rows[0].database !== "postgres" ||
    result.rows[0].actor !== "postgres"
  ) {
    await db.end();
    throw new Error("Identitas database/actor tidak sesuai kontrak migration.");
  }
  console.log(
    "Target dev terverifikasi melalui URL/ref Auth dan koneksi TLS PostgreSQL. Tidak ada secret dicetak.",
  );
  return db;
}
async function main() {
  if (!["verify", "migrate", "provision"].includes(command))
    throw new Error("Perintah tidak dikenal.");
  const ref = resolveProjectRef(process.env);
  const db = await verify();
  try {
    if (command === "verify") return;
    if (process.env.PIKO_ALLOW_DEV_WRITE !== ref)
      throw new Error(
        "PIKO_ALLOW_DEV_WRITE harus menyebut project dev yang diotorisasi.",
      );
    await db.query("select pg_advisory_lock(713524014)");
    if (command === "migrate") {
      await db.query("begin");
      try {
        await db.query("create schema if not exists piko_migrations");
        await db.query(
          "create table if not exists piko_migrations.versions(name text primary key,sha256 text not null,applied_at timestamptz not null default now())",
        );
        for (const name of (await readdir("supabase/migrations"))
          .filter((n) => n.endsWith(".sql"))
          .sort()) {
          const sql = await readFile("supabase/migrations/" + name, "utf8"),
            hash = createHash("sha256").update(sql).digest("hex");
          const old = await db.query(
            "select sha256 from piko_migrations.versions where name=$1",
            [name],
          );
          if (old.rowCount) {
            if (old.rows[0].sha256 !== hash)
              throw new Error(
                "Checksum migration berubah; jangan edit migration yang sudah diterapkan.",
              );
            continue;
          }
          await db.query(sql);
          await db.query(
            "insert into piko_migrations.versions(name,sha256) values($1,$2)",
            [name, hash],
          );
          console.log("Migration diterapkan:", name);
        }
        await db.query("commit");
      } catch (e) {
        await db.query("rollback");
        throw e;
      }
    } else {
      const secret = required("SUPABASE_SECRET_KEY"),
        password = required("PIKO_DEV_PASSWORD");
      if (password.length < 16)
        throw new Error("Password sintetis minimal 16 karakter.");
      for (const role of ["management", "barista", "purchaser"]) {
        const email = `piko.${role}@example.test`;
        const saved = await db.query(
          "insert into piko_private.provisioning_attempts(id,email,role) values($1,$2,$3) on conflict(email) do nothing returning id",
          [randomUUID(), email, role],
        );
        const attempt = (
          await db.query(
            "select * from piko_private.provisioning_attempts where email=$1",
            [email],
          )
        ).rows[0];
        let user;
        if (attempt.auth_user_id) {
          user = await request("/auth/v1/admin/users/" + attempt.auth_user_id, {
            headers: { apikey: secret },
          });
          if (user.app_metadata?.piko_attempt !== attempt.id)
            throw new Error("Identitas attempt Auth tidak cocok.");
        } else {
          // An existing attempt without confirmed user may have committed in Auth; never blindly create again.
          if (!saved.rowCount)
            throw new Error(
              "Attempt sebelumnya belum terkonfirmasi. Reconciliation manual identitas Auth diperlukan sebelum retry.",
            );
          try {
            user = await request("/auth/v1/admin/users", {
              method: "POST",
              headers: {
                apikey: secret,

                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                email,
                password,
                email_confirm: true,
                app_metadata: { piko_attempt: attempt.id },
              }),
            });
          } catch (e) {
            await db.query(
              "update piko_private.provisioning_attempts set state='review-required' where id=$1",
              [attempt.id],
            );
            throw e;
          }
        }
        await db.query("begin");
        try {
          await db.query(
            "insert into piko_private.app_users(user_id,role,display_name,is_active,provisioning_state) values($1,$2,$3,true,'ready') on conflict(user_id) do nothing",
            [user.id, role, "Dev " + role],
          );
          const profile = (
            await db.query(
              "select role,is_active,provisioning_state from piko_private.app_users where user_id=$1",
              [user.id],
            )
          ).rows[0];
          if (
            profile.role !== role ||
            !profile.is_active ||
            profile.provisioning_state !== "ready"
          )
            throw new Error(
              "Role/status akun existing tidak ready; review diperlukan.",
            );
          await db.query(
            "update piko_private.provisioning_attempts set auth_user_id=$2,state='ready' where id=$1",
            [attempt.id, user.id],
          );
          await db.query(
            "insert into piko_private.audit_events(actor_id,action,entity_id) values($1,'DEV_PROVISIONED',$1)",
            [user.id],
          );
          await db.query("commit");
        } catch (e) {
          await db.query("rollback");
          throw e;
        }
        console.log("Akun sintetis ready:", role);
      }
    }
  } finally {
    await db.end();
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error &&
      /^(Konfigurasi|Target|Identitas|Public signup|PIKO_|Password|Attempt|Checksum|Protokol|Role|Perintah|Supabase)/.test(
        error.message,
      )
      ? error.message
      : "Operasi Cloud ditahan/gagal; detail koneksi tidak dicetak.",
  );
  process.exitCode = 1;
});
