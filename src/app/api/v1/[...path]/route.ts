import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { session, setSession, clearSession } from "../../../../lib/auth";
import { isAllowedOrigin } from "../../../../lib/origin";
import { validateReportQuery } from "../../../../features/reporting/report-domain";
import { validateCountRevision } from "../../../../features/operations/stock-count-domain";
import { validateUserUpdate } from "../../../../features/accounts/account-domain";
import { ApiError, supabase, rpc } from "../../../../lib/supabase";
import { quantity, type BaseUnit } from "../../../../features/inventory/domain";
import { costIdr } from "../../../../features/inventory/cost-model";
import { validateUsagePayload, UsageValidationError } from "../../../../features/operations/usage-domain";
import { validateRequest, validateDecision, validateRequestLineEdit, validateRequestLineCancel, validateRequestCancel } from "../../../../features/operations/request-domain";
import { purchasingCapabilities, validatePurchase, validateReceiving, validateCloseRemainder, validateValuationCorrection } from "../../../../features/operations/purchase-domain";
import {
  requestBody,
  passwordValue,
  readBoundedJson,
} from "../../../../lib/request-validation";
export const runtime = "nodejs";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function id(value: unknown, optional = false): string | null {
  if (optional && value === null) return null;
  if (typeof value !== "string" || !uuid.test(value))
    throw new ApiError(422, "INVALID_ID", "Identitas tidak sah.");
  return value;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new ApiError(422, "INVALID_INPUT", "Periksa isian wajib.");
  return value.trim();
}
function active(value: unknown): boolean {
  if (typeof value !== "boolean")
    throw new ApiError(422, "INVALID_INPUT", "Status tidak sah.");
  return value;
}
async function handle(request: NextRequest) {
  const path = request.nextUrl.pathname.replace("/api/v1/", "");
  try {
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      if (!isAllowedOrigin(origin, process.env))
        throw new ApiError(
          403,
          "ORIGIN_REJECTED",
          "Asal permintaan tidak diizinkan.",
        );
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        throw new ApiError(415, "JSON_REQUIRED", "Gunakan format JSON.");
    }
    const allowed: Record<string, string[]> = {
      "auth/login": ["email", "password"],
      "auth/logout": [],
      "auth/refresh": [],
      categories: ["id", "name", "is_active"],
      items: [
        "id",
        "category_id",
        "sku",
        "name",
        "base_unit",
        "minimum_qty",
        "reference_price_idr",
        "is_active",
      ],
      "inventory/opening-balances": ["item_id", "quantity", "expected_unit", "actual_unit_cost", "cost_evidence"],
      "inventory/usages": ["item_id", "quantity", "expected_unit", "kind", "reason", "note", "source", "reference", "window_start", "window_end"],
      "purchase-requests": ["lines", "notes"],
      "purchase-requests/decisions": ["line_id", "revision", "decision", "reason"],
      "purchase-requests/lines/edit": ["line_id", "revision", "quantity", "expected_unit"],
      "purchase-requests/lines/cancel": ["line_id", "revision", "reason"],
      "purchase-requests/cancel": ["request_id", "revision", "reason"],
      purchases: ["request_id", "supplier", "reference_no", "notes", "lines"],
      "purchases/receivings": ["purchase_id", "lines", "over_receive_reason"],
      "purchases/remainders/close": ["purchase_line_id", "revision", "reason"],
      "valuation/corrections": ["movement_id", "revision", "new_unit_cost", "reason"],
      "stock-counts": ["item_ids"],
      "stock-counts/lines": ["count_id", "revision", "item_id", "physical_qty"],
      "stock-counts/submit": ["count_id", "revision"],
      "stock-counts/approve": ["count_id", "revision", "costs"],
      "stock-counts/post": ["count_id", "revision"],
    };
    const input =
      request.method === "GET"
        ? {}
        : requestBody(await readBoundedJson(request), /^management\/users\/[^/]+$/.test(path) ? ["role", "is_active", "revision", "reason"] : allowed[path] ?? []);
    if (path === "auth/login" && request.method === "POST") {
      const email = text(input.email, 254),
        password = passwordValue(input.password);
      let data;
      try {
        data = await supabase("/auth/v1/token?grant_type=password", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
      } catch (e) {
        if (e instanceof ApiError && e.status !== 503)
          throw new ApiError(
            401,
            "LOGIN_FAILED",
            "Email atau kata sandi tidak sesuai.",
          );
        throw e;
      }
      await rpc("piko_profile", {}, data.access_token);
      await setSession(data);
      return NextResponse.json(
        { data: { ready: true } },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (path === "auth/logout" && request.method === "POST") {
      const token = (await cookies()).get("piko_access")?.value;
      let remoteRevoked = !token;
      try {
        if (token) {
          await supabase("/auth/v1/logout", { method: "POST" }, token);
          remoteRevoked = true;
        }
      } catch {
        // Ending the local session must still work while Auth is unavailable.
      } finally {
        await clearSession();
      }
      return NextResponse.json(
        { data: { signedOut: true, remoteRevoked } },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (path === "auth/refresh" && request.method === "POST") {
      const refresh = (await cookies()).get("piko_refresh")?.value;
      if (!refresh)
        throw new ApiError(401, "UNAUTHENTICATED", "Silakan masuk kembali.");
      const data = await supabase("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: JSON.stringify({ refresh_token: refresh }),
      });
      await rpc("piko_profile", {}, data.access_token);
      await setSession(data);
      return NextResponse.json({ data: { ready: true } });
    }
    const write = request.method !== "GET";
const { token, profile } = await session(write && !["inventory/usages", "purchase-requests", "purchase-requests/decisions", "purchase-requests/lines/edit", "purchase-requests/lines/cancel", "purchase-requests/cancel", "purchases", "purchases/receivings", "purchases/remainders/close", "valuation/corrections", "stock-counts", "stock-counts/lines", "stock-counts/submit", "stock-counts/approve", "stock-counts/post"].includes(path));
    let result;
    if (path === "auth/me" && !write) result = profile;
    else if (path === "management/users" && !write) {
      if (profile.role !== "management") throw new ApiError(403,"FORBIDDEN","Akun hanya dikelola Management.");
      if ([...request.nextUrl.searchParams.keys()].length) throw new ApiError(422,"INVALID_FILTER","Filter akun tidak sah.");
      result = await rpc("piko_users", {}, token);
    }
    else if (/^management\/users\/[^/]+$/.test(path) && request.method === "PATCH") {
      let payload;
      try { payload = validateUserUpdate({...input,user_id:id(path.split('/')[2])}); }
      catch { throw new ApiError(422,"INVALID_USER_UPDATE","Periksa role, status, revisi dan alasan perubahan akun."); }
      result = await rpc("piko_update_user",{p_key:id(request.headers.get("idempotency-key")),p_payload:payload},token);
    }
    else if (path === "management/reports" && !write) {
      if (profile.role !== "management") throw new ApiError(403, "FORBIDDEN", "Laporan hanya untuk Management.");
      let query;
      try { query = validateReportQuery(request.nextUrl.searchParams); }
      catch (error) { throw new ApiError(422, "INVALID_REPORT", error instanceof Error ? error.message : "Filter laporan tidak sah."); }
      result = await rpc("piko_management_reports", query, token);
    }
    else if (/^stock-counts\/[^/]+\/audit$/.test(path) && !write) {
      if (profile.role!=="management") throw new ApiError(403,"FORBIDDEN","Audit opname hanya untuk Management.");
      if ([...request.nextUrl.searchParams.keys()].length) throw new ApiError(422,"INVALID_FILTER","Filter audit tidak sah.");
      result=await rpc("piko_count_audit",{p_id:id(path.split("/")[1])},token);
    }
    else if ((path === "stock-counts" || /^stock-counts\/[^/]+$/.test(path)) && !write) {
      if (!["barista", "management"].includes(profile.role)) throw new ApiError(403,"FORBIDDEN","Akses opname tidak diizinkan.");
      const params=request.nextUrl.searchParams,offset=params.get("offset")??"0",limit=params.get("limit")??"25";
      if ([...params.keys()].some(key=>!["offset","limit"].includes(key))||!/^[0-9]{1,6}$/.test(offset)||Number(offset)>100000||!/^[0-9]{1,3}$/.test(limit)||Number(limit)<1||Number(limit)>100) throw new ApiError(422,"INVALID_PAGE","Halaman opname tidak sah.");
      result=await rpc("piko_counts",{p_id:path==="stock-counts"?null:id(path.split("/")[1]),p_offset:Number(offset),p_limit:Number(limit)},token);
    }
    else if (path.startsWith("stock-counts") && request.method==="POST") {
      const actions:Record<string,string>={"stock-counts":"piko_count_create","stock-counts/lines":"piko_count_update","stock-counts/submit":"piko_count_submit","stock-counts/approve":"piko_count_approve","stock-counts/post":"piko_count_post"};
      const fn=actions[path];if (!fn) throw new ApiError(404,"NOT_FOUND","Halaman tidak ditemukan.");
      if (!(path==="stock-counts/approve"||path==="stock-counts/post"?profile.role==="management":["barista","management"].includes(profile.role))) throw new ApiError(403,"FORBIDDEN","Aksi opname tidak diizinkan.");
      if (path==="stock-counts") {
        if (!Array.isArray(input.item_ids)||input.item_ids.length<1||input.item_ids.length>100) throw new ApiError(422,"INVALID_COUNT","Pilih 1–100 barang.");
        result=await rpc(fn,{p_key:id(request.headers.get("idempotency-key")),p_payload:{item_ids:input.item_ids.map(value=>id(value))}},token);
      } else {
        let revision;
        try { revision = validateCountRevision(input.revision); }
        catch { throw new ApiError(422,"INVALID_COUNT_REVISION","Revision opname tidak sah. Muat ulang data."); }
        result=await rpc(fn,{p_key:id(request.headers.get("idempotency-key")),p_payload:{...input,revision,count_id:id(input.count_id),...(path==="stock-counts/lines"?{item_id:id(input.item_id)}:{})}},token);
      }
    }
    else if (path === "inventory/scan" && !write) {
      const params=request.nextUrl.searchParams,code=params.get("code");
      if ([...params.keys()].some(key=>key!=="code")||!code||code.length>160) throw new ApiError(422,"INVALID_BARCODE","Masukkan ID barang atau SKU yang valid.");
 result=(await rpc("piko_scan_item",{p_code:code},token) as {item:unknown}).item;
    }
    else if (path === "valuation/recoveries" && !write) {
      if (profile.role !== "management") throw new ApiError(403,"FORBIDDEN","Akses verifikasi biaya tidak diizinkan.");
      const params=request.nextUrl.searchParams,offset=params.get("offset")??"0",limit=params.get("limit")??"50";
      if ([...params.keys()].some(key=>!["offset","limit"].includes(key))||!/^[0-9]{1,6}$/.test(offset)||Number(offset)>100000||!/^[0-9]{1,3}$/.test(limit)||Number(limit)<1||Number(limit)>100) throw new ApiError(422,"INVALID_PAGE","Halaman pemulihan biaya tidak sah.");
      result=await rpc("piko_valuation_recoveries",{p_offset:Number(offset),p_limit:Number(limit)},token);
    }
    else if (path === "valuation/corrections" && request.method === "POST") {
      if (profile.role !== "management") throw new ApiError(403,"FORBIDDEN","Hanya Management dapat memverifikasi biaya.");
      let payload;try{payload=validateValuationCorrection(input);}catch(error){throw new ApiError(422,"INVALID_VALUATION_CORRECTION",error instanceof Error?error.message:"Periksa biaya dan alasan verifikasi.");}
      result=await rpc("piko_correct_valuation",{p_key:id(request.headers.get("idempotency-key")),p_payload:payload},token);
    }
    else if ((path === "purchases" || /^purchases\/[^/]+$/.test(path)) && !write) {
      const capabilities = purchasingCapabilities(profile.role);
      if (!capabilities.procure && !capabilities.receive) throw new ApiError(403, "FORBIDDEN", "Akses data pembelian tidak diizinkan.");
      const params=request.nextUrl.searchParams,offset=params.get("offset")??"0",limit=params.get("limit")??"25";
      if ([...params.keys()].some(key=>!["offset","limit"].includes(key))||!/^[0-9]{1,6}$/.test(offset)||Number(offset)>100000||!/^[0-9]{1,3}$/.test(limit)||Number(limit)<1||Number(limit)>100)
        throw new ApiError(422,"INVALID_PAGE","Halaman pembelian tidak sah.");
      result=await rpc(capabilities.procure ? "piko_purchases" : "piko_receivables",{p_id:path==="purchases"?null:id(path.split("/")[1]),p_offset:Number(offset),p_limit:Number(limit)},token);
    }
    else if (path === "purchases" && request.method === "POST") {
      if (!purchasingCapabilities(profile.role).procure) throw new ApiError(403,"FORBIDDEN","Akses membuat pembelian tidak diizinkan.");
      let payload;try{payload=validatePurchase(input);}catch(error){throw new ApiError(422,"INVALID_PURCHASE",error instanceof Error?error.message:"Periksa data pembelian.");}
      result=await rpc("piko_create_purchase",{p_key:id(request.headers.get("idempotency-key")),p_payload:payload},token);
    }
    else if (path === "purchases/receivings" && request.method === "POST") {
      if (!purchasingCapabilities(profile.role).receive) throw new ApiError(403,"FORBIDDEN","Akses penerimaan tidak diizinkan.");
      let payload;try{payload=validateReceiving(input);}catch(error){throw new ApiError(422,"INVALID_RECEIVING",error instanceof Error?error.message:"Periksa jumlah penerimaan.");}
      result=await rpc("piko_post_receiving",{p_key:id(request.headers.get("idempotency-key")),p_payload:payload},token);
    }
    else if (path === "purchases/remainders/close" && request.method === "POST") {
      if (profile.role !== "management") throw new ApiError(403,"FORBIDDEN","Hanya Management dapat menyetujui penutupan sisa.");
      let payload;try{payload=validateCloseRemainder(input);}catch(error){throw new ApiError(422,"INVALID_REMAINDER_CLOSURE",error instanceof Error?error.message:"Periksa alasan penutupan.");}
      result=await rpc("piko_close_purchase_remainder",{p_key:id(request.headers.get("idempotency-key")),p_payload:payload},token);
    }
    else if ((path === "purchase-requests" || /^purchase-requests\/[^/]+$/.test(path)) && !write) {
      const params = request.nextUrl.searchParams;
      const offset = params.get("offset") ?? "0", limit = params.get("limit") ?? "25";
      if ([...params.keys()].some(key => !["offset", "limit"].includes(key)) ||
        !/^\d{1,6}$/.test(offset) || Number(offset) > 100000 || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)
        throw new ApiError(422, "INVALID_PAGE", "Halaman permintaan tidak sah.");
      result = await rpc("piko_requests", { p_id: path === "purchase-requests" ? null : id(path.split("/")[1]), p_offset: Number(offset), p_limit: Number(limit) }, token);
    }
    else if (/^operations\/request\/[^/]+$/.test(path) && !write)
      result = await rpc("piko_request_operation", { p_key: id(path.split("/")[2]) }, token);
    else if (["purchase-requests", "purchase-requests/decisions"].includes(path) && request.method === "POST") {
      const decision = path.endsWith("/decisions");
      if (!(decision ? ["purchaser", "management"] : ["barista", "management"]).includes(profile.role))
        throw new ApiError(403, "FORBIDDEN", "Akses permintaan ini tidak diizinkan.");
      let payload;
      try { payload = decision ? validateDecision(input) : validateRequest(input); }
      catch (error) { throw new ApiError(422, "INVALID_REQUEST", error instanceof Error ? error.message : "Periksa isian permintaan."); }
      result = await rpc(decision ? "piko_decide_request_line" : "piko_submit_request", { p_key: id(request.headers.get("idempotency-key")), p_payload: payload }, token);
    }
    else if (["purchase-requests/lines/edit", "purchase-requests/lines/cancel", "purchase-requests/cancel"].includes(path) && write) {
      if (!['barista','management'].includes(profile.role)) throw new ApiError(403,"FORBIDDEN","Aksi ini tersedia bagi pembuat permintaan dan Management.");
      let payload,fn;
      try {
        if(path.endsWith('/lines/edit')){payload=validateRequestLineEdit(input);fn='piko_edit_request_line';}
        else if(path.endsWith('/lines/cancel')){payload=validateRequestLineCancel(input);fn='piko_cancel_request_line';}
        else{payload=validateRequestCancel(input);fn='piko_cancel_request';}
      } catch(error) { throw new ApiError(422,"INVALID_REQUEST_CHANGE",error instanceof Error?error.message:"Perubahan permintaan tidak sah."); }
      result=await rpc(fn,{p_key:id(request.headers.get('idempotency-key')),p_payload:payload},token);
    }
    else if (path === "categories" && !write)
      result = await rpc("piko_categories", {}, token);
    else if (path === "inventory/balances" && !write)
      result = await rpc("piko_stock", {}, token);
    else if (path === "inventory/movements" && !write) {
      const params = request.nextUrl.searchParams;
      if ([...params.keys()].some((key) => !["item_id", "offset", "limit"].includes(key)))
        throw new ApiError(422, "INVALID_FILTER", "Filtrasi riwayat tidak sah.");
      const offset = params.get("offset") ?? "0";
      const limit = params.get("limit") ?? "25";
      if (!/^\d{1,6}$/.test(offset) || Number(offset) > 100000 || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)
        throw new ApiError(422, "INVALID_PAGE", "Halaman riwayat tidak sah.");
      result = await rpc("piko_movement_history", { p_item: id(params.get("item_id"), true), p_offset: Number(offset), p_limit: Number(limit) }, token);
    }
    else if (/^operations\/usage\/[^/]+$/.test(path) && !write)
      result = await rpc("piko_usage_operation", { p_key: id(path.split("/")[2]) }, token);
    else if (path === "inventory/usages" && request.method === "POST") {
      if (!["barista", "management"].includes(profile.role))
        throw new ApiError(403, "FORBIDDEN", "Akses pencatatan pemakaian tidak diizinkan.");
      result = await rpc("piko_post_usage", { p_key: id(request.headers.get("idempotency-key")), p_payload: validateUsagePayload(input) }, token);
    }
    else if (/^operations\/opening\//.test(path) && !write)
      result = await rpc(
        "piko_operation",
        { p_key: id(path.split("/")[2]) },
        token,
      );
    else if (
      path === "categories" &&
      ["POST", "PATCH"].includes(request.method)
    )
      result = await rpc(
        "piko_save_category",
        {
          p_id: id(input.id ?? null, true),
          p_name: text(input.name, 100),
          p_active: active(input.is_active),
        },
        token,
      );
    else if (path === "items" && ["POST", "PATCH"].includes(request.method)) {
      const unit = text(input.base_unit, 3) as BaseUnit;
      result = await rpc(
        "piko_save_item",
        {
          p_id: id(input.id ?? null, true),
          p_category: id(input.category_id),
          p_sku: text(input.sku, 64),
          p_name: text(input.name, 160),
          p_unit: unit,
          p_minimum: input.minimum_qty == null || input.minimum_qty === "" ? null : quantity(input.minimum_qty, unit),
          p_active: active(input.is_active),
          ...(Object.hasOwn(input, "reference_price_idr") ? { p_reference_price: costIdr(input.reference_price_idr) } : {}),
        },
        token,
      );
    } else if (
      path === "inventory/opening-balances" &&
      request.method === "POST"
    ) {
      const key = id(request.headers.get("idempotency-key"));
      // DB validates the actual item unit; never trust the unit supplied by the browser.
      result = await rpc(
        "piko_opening",
        {
          p_key: key,
          p_item: id(input.item_id),
          p_quantity: quantity(input.quantity, input.expected_unit as BaseUnit),
          p_unit: text(input.expected_unit, 3),
          ...(Object.hasOwn(input, "actual_unit_cost") ? {
            p_actual_unit_cost: costIdr(input.actual_unit_cost),
            p_cost_evidence: input.cost_evidence == null || input.cost_evidence === "" ? null : text(input.cost_evidence, 2000),
          } : {}),
        },
        token,
      );
    } else throw new ApiError(404, "NOT_FOUND", "Halaman tidak ditemukan.");
    return NextResponse.json(
      { data: result },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const e =
      error instanceof ApiError
        ? error
        : error instanceof UsageValidationError
          ? new ApiError(422, "INVALID_USAGE", error.message)
        : error instanceof RangeError
          ? new ApiError(413, "TOO_LARGE", "Permintaan terlalu besar.")
          : new ApiError(
              422,
              "INVALID_INPUT",
              "Permintaan belum dapat diproses.",
            );
    return NextResponse.json(
      {
        error: {
          code: e.code,
          message: e.message,
          requestId: crypto.randomUUID(),
        },
      },
      { status: e.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export const GET = handle;
export const POST = handle;
export const PATCH = handle;
