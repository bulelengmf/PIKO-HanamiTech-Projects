import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { resolveProjectRef } from "./cloud-target.mjs";
import {
  authClient, authorizeOperator, provisionEmployee, requireUsersTarget,
  validateEmail, validateEmployee, validatePassword, verifyEmployee,
} from "./users-provision.mjs";

export function terminalPrompt(input = process.stdin, output = process.stdout) {
  let hidden = false;
  const display = new Writable({ write(chunk, _encoding, done) {
    if (!hidden) output.write(chunk);
    done();
  } });
  const rl = createInterface({ input, output: display, terminal: true, historySize: 0 });
  const cancellation = new AbortController();
  rl.on("close", () => cancellation.abort());
  rl.on("SIGINT", () => rl.close());
  return {
    async ask(label, secret = false) {
      hidden = secret;
      try {
        if (secret) output.write(label);
        return await rl.question(secret ? "" : label, { signal: cancellation.signal });
      } catch (error) {
        if (cancellation.signal.aborted) throw Error("CANCELLED");
        throw error;
      } finally {
        if (secret) output.write("\n");
        hidden = false;
      }
    },
    close() { rl.close(); display.end(); },
  };
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("TTY_REQUIRED");
  const projectRef = resolveProjectRef(process.env);
  const { params, verifyOnly } = requireUsersTarget(process.env, process.argv.slice(2));
  const auth = authClient(process.env);
  const settings = await auth.settings();
  if (settings?.disable_signup !== true) throw Error("SIGNUP_NOT_DISABLED");
  const { Client } = await import("pg");
  const db = new Client({ ...params, query_timeout: 30000, statement_timeout: 30000 });
  // Connection failures must not become unhandled EventEmitter errors containing connection details.
  db.on("error", () => {});
  const prompt = terminalPrompt();
  let token;
  try {
    await db.connect();
    const { rows } = await db.query("select current_database() as database,current_user as actor");
    if (rows[0]?.database !== "postgres" || rows[0]?.actor !== "postgres") throw Error("TARGET_IDENTITY_MISMATCH");
    console.log(`Target: project Supabase (${projectRef}); ${verifyOnly ? "verifikasi akun" : "pembuatan akun"}.`);
    const operatorEmail = validateEmail(await prompt.ask("Email operator Management: "));
    const operatorPassword = await prompt.ask("Password operator (tersembunyi): ", true);
    const session = await auth.login(operatorEmail, operatorPassword);
    token = session?.access_token;
    if (typeof token !== "string" || !token) throw Error("FORBIDDEN");
    await authorizeOperator(db, auth, token);
    let result;
    if (verifyOnly) {
      const email = await prompt.ask("Email karyawan yang diverifikasi: ");
      result = await verifyEmployee({ db, auth, token, email });
    } else {
      const input = validateEmployee({
        name: await prompt.ask("Nama lengkap karyawan: "),
        email: await prompt.ask("Email karyawan: "),
        role: await prompt.ask("Role (barista/purchaser/management): "),
      });
      const password = validatePassword(
        await prompt.ask("Password awal, minimal 16 karakter (tersembunyi): ", true),
        await prompt.ask("Ulangi password awal (tersembunyi): ", true),
      );
      console.log(`Konfirmasi: ${input.name} | ${input.email} | ${input.role}`);
      if (await prompt.ask(`Ketik ${projectRef} untuk melanjutkan: `) !== projectRef) throw Error("CANCELLED");
      result = await provisionEmployee({ db, auth, token, input, password });
    }
    console.log(`Terverifikasi ready: role=${result.role}; user_id=${result.userId}; attempt_id=${result.attemptId}`);
  } finally {
    prompt.close();
    if (token) await auth.logout(token).catch(() => {});
    await db.end().catch(() => {});
  }
}

const MESSAGES = {
  TTY_REQUIRED: "Gunakan terminal interaktif; input melalui pipe ditolak.",
  EXPLICIT_DEVELOPMENT_TARGET_REQUIRED: "Gunakan --environment development --project-ref <SUPABASE_PROJECT_REF> [--verify].",
  INVALID_DEVELOPMENT_CONFIGURATION: "Konfigurasi development/izin tulis tidak lengkap atau tidak sah.",
  TARGET_IDENTITY_MISMATCH: "Identitas database tidak cocok; operasi ditolak.",
  SIGNUP_NOT_DISABLED: "Public signup belum terbukti tertutup; operasi ditolak.",
  FORBIDDEN: "Operator harus Management terautentikasi, aktif dan ready.",
  INVALID_NAME: "Nama wajib diisi, maksimal 160 karakter, tanpa karakter kontrol.",
  INVALID_EMAIL: "Format email tidak sah; gunakan alamat email ASCII yang valid.",
  INVALID_ROLE: "Role wajib barista, purchaser atau management.",
  INVALID_PASSWORD: "Password wajib cocok, minimal 16 karakter, maksimal 72 byte UTF-8, tanpa karakter kontrol.",
  CANCELLED: "Dibatalkan tanpa membuat akun.",
  AUTH_REQUEST_FAILED: "Permintaan Auth gagal atau hasil belum pasti. Retry dengan input yang sama untuk rekonsiliasi; jangan membuat identitas lain.",
  REVIEW_REQUIRED: "Hasil Auth belum terbukti. Review operator diperlukan; create otomatis ditahan.",
  ATTEMPT_CONFLICT: "Attempt existing tidak cocok. Nama/email/role harus sama; provisioning sintetis tidak boleh diambil alih.",
  IDENTITY_CONFLICT: "Identitas Auth bertentangan; tidak ada akun existing yang diubah.",
  PROFILE_CONFLICT: "Profil/status/audit tidak cocok; tidak ada akun existing yang diubah.",
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(MESSAGES[error?.message] ?? "Operasi ditahan/gagal; detail sensitif tidak dicetak. Periksa target dan retry input yang sama untuk rekonsiliasi.");
    process.exitCode = 1;
  });
}
