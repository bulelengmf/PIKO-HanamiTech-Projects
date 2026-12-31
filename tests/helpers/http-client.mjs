import assert from "node:assert/strict";
import { browserTestOrigin, requireDisposableTestTarget, requireApprovedOperationalTestTarget } from "../../scripts/cloud-target.mjs";

export async function httpClient(role, { operational = false } = {}) {
  (operational ? requireApprovedOperationalTestTarget : requireDisposableTestTarget)(process.env);
  const origin = browserTestOrigin(process.env);
  const identity = await fetch(origin + "/login", { redirect: "error", signal: AbortSignal.timeout(15000) });
  assert.equal(identity.status, 200, "Expected the local Piko login page before sending synthetic credentials");
  assert.match(await identity.text(), /<title>Piko/);
  const cookies = new Map();
  async function request(path, method = "GET", body, key) {
    const response = await fetch(origin + "/api/v1/" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Origin: origin, "Content-Type": "application/json", Cookie: [...cookies].map(([name, value]) => name + "=" + value).join("; "), ...(key ? { "Idempotency-Key": key } : {}) },
      ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    for (const value of response.headers.getSetCookie()) {
      const [pair] = value.split(";");
      const split = pair.indexOf("=");
      cookies.set(pair.slice(0, split), pair.slice(split + 1));
    }
    return response;
  }
  const login = await request("auth/login", "POST", { email: "piko." + role + "@example.test", password: process.env.PIKO_DEV_PASSWORD });
  assert.equal(login.status, 200, "Synthetic role login must succeed");
  return request;
}
