import "dotenv/config";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { pool, initializeDatabase } from "./db.js";
import { customEntityTables } from "./schema.js";
import {
  attributeSqlTypes,
  calculateInvoiceLine,
  fieldKeyFromLabel,
  normalizePinCode,
  roundMoney,
  validateAttributeValue,
} from "./domain.js";

const app = express();
const port = Number(process.env.PORT || process.env.API_PORT || 3001);
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const allowedCustomerFields = ["Address", "Phone", "Email", "PAN", "GSTIN", "Date of birth"];
const allowedStaffFields = ["Address", "Phone", "Email", "Role", "Joining date", "Salary"];
const allowedBillingFields = ["HSN/SAC code", "CGST", "SGST", "Making charge", "Other charge"];
const paymentMethods = ["Cash", "UPI", "Bank transfer", "Card", "Cheque", "Other"];
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(__dirname, "..");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function sessionToken(req) {
  const cookieHeader = req.headers.cookie || "";
  const pair = cookieHeader.split(";").map((value) => value.trim()).find((value) => value.startsWith("jl_session="));
  return pair ? decodeURIComponent(pair.slice("jl_session=".length)) : "";
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function detectLogoMimeType(data) {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "";
}

function setSessionCookie(res, token) {
  res.cookie("jl_session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: sessionLifetimeMs,
  });
}

function safeJson(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function amount(value) {
  return Number(value || 0);
}

function mapUser(row) {
  return {
    id: row.id,
    role: row.role,
    shopId: row.shop_id,
    username: row.username,
    name: row.display_name,
    email: row.email,
    phone: row.phone,
  };
}

function mapShop(row, customAttributes = []) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    owner: row.owner,
    address: row.address,
    pinCode: row.pin_code,
    logoUrl: row.has_logo ? `/api/shops/${row.id}/logo` : "",
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    pan: row.pan,
    state: row.state_name,
    city: row.city,
    country: row.country,
    enabled: Boolean(row.enabled),
    adminName: row.admin_name || "",
    adminUsername: row.admin_username || "",
    adminEmail: row.admin_email || "",
    adminPhone: row.admin_phone || "",
    customerFields: safeJson(row.customer_fields),
    staffFields: safeJson(row.staff_fields),
    billingFields: safeJson(row.billing_fields),
    customValues: customValueMap(row, customAttributes),
  };
}

function customValueMap(row, definitions) {
  const values = {};
  for (const definition of definitions) {
    if (!Object.hasOwn(row, definition.column_name)) continue;
    const value = row[definition.column_name];
    values[definition.field_key] = definition.data_type === "boolean" && value !== null
      ? Boolean(value)
      : value;
  }
  return values;
}

function mapCustomer(row, customAttributes = []) {
  return {
    id: row.id,
    shopId: row.shop_id,
    name: row.name,
    address: row.address,
    pinCode: row.pin_code,
    phone: row.phone,
    email: row.email,
    pan: row.pan,
    gstin: row.gstin,
    dob: row.date_of_birth || "",
    customValues: customValueMap(row, customAttributes),
  };
}

function mapStaff(row, customAttributes = []) {
  return {
    id: row.id,
    shopId: row.shop_id,
    name: row.name,
    address: row.address,
    pinCode: row.pin_code,
    phone: row.phone,
    email: row.email,
    role: row.staff_role,
    joiningDate: row.joining_date || "",
    salary: row.salary === null ? "" : amount(row.salary),
    customValues: customValueMap(row, customAttributes),
  };
}

function mapProduct(row, customAttributes = []) {
  return {
    id: row.id,
    shopId: row.shop_id,
    metal: row.metal,
    name: row.name,
    purity: row.purity,
    weight: amount(row.weight),
    description: row.description,
    makingPct: amount(row.making_pct),
    otherPct: amount(row.other_pct),
    cgst: amount(row.cgst_pct),
    sgst: amount(row.sgst_pct),
    hsn: row.hsn,
    customValues: customValueMap(row, customAttributes),
  };
}

function mapLine(row) {
  return {
    id: row.id,
    productId: row.product_id || "",
    metal: row.metal,
    name: row.name,
    description: row.description,
    purity: row.purity,
    weight: amount(row.weight),
    rate: amount(row.rate),
    makingPct: amount(row.making_pct),
    otherPct: amount(row.other_pct),
    cgst: amount(row.cgst_pct),
    sgst: amount(row.sgst_pct),
    hsn: row.hsn,
  };
}

function mapInvoice(row, nested, customAttributes = []) {
  return {
    id: row.id,
    shopId: row.shop_id,
    number: row.invoice_number,
    date: row.invoice_date,
    customerId: row.customer_id || "",
    customerName: row.customer_name,
    customerAddress: row.customer_address,
    customerPhone: row.customer_phone,
    customerPan: row.customer_pan,
    customerGstin: row.customer_gstin,
    shopName: row.shop_name,
    shopAddress: row.shop_address,
    shopOwner: row.shop_owner,
    shopPhone: row.shop_phone,
    shopEmail: row.shop_email,
    shopGstin: row.shop_gstin,
    shopPan: row.shop_pan,
    lines: nested.lines.filter((item) => item.invoice_id === row.id).map(mapLine),
    total: amount(row.total),
    cgstTotal: amount(row.cgst_total),
    sgstTotal: amount(row.sgst_total),
    payments: nested.payments.filter((item) => item.invoice_id === row.id).map((item) => ({
      id: item.id,
      date: item.payment_date,
      amount: amount(item.amount),
      method: item.method,
      reference: item.reference,
      note: item.note,
    })),
    followUps: nested.followUps.filter((item) => item.invoice_id === row.id).map((item) => ({
      id: item.id,
      date: item.follow_up_date,
      note: item.note,
      status: item.status,
      completedAt: item.completed_at || undefined,
    })),
    customValues: customValueMap(row, customAttributes),
  };
}

function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, "Sign in to continue."));
  next();
}

function requireSuperadmin(req, _res, next) {
  if (req.user?.role !== "superadmin") return next(new HttpError(403, "Superadmin access is required."));
  next();
}

async function loadAttributes(shopId, entity) {
  const [rows] = await pool.execute(
    "SELECT id, shop_id, entity, label, field_key, data_type, required, column_name FROM custom_attributes WHERE shop_id = ? AND entity = ? ORDER BY created_at, label",
    [shopId, entity],
  );
  return rows;
}

async function readCustomValues(shopId, entity, input, creating) {
  const definitions = await loadAttributes(shopId, entity);
  const values = [];
  const supplied = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  for (const definition of definitions) {
    const present = Object.hasOwn(supplied, definition.field_key);
    if (!present && !creating) continue;
    let value;
    try {
      value = validateAttributeValue(definition, present ? supplied[definition.field_key] : undefined);
    } catch (error) {
      fail(400, error.message);
    }
    values.push({ ...definition, value });
  }
  return values;
}

function customValuesForResponse(row, definitions) {
  return customValueMap(row, definitions);
}

async function checkShopAccess(req, requestedShopId) {
  if (req.user.role === "shopAdmin") {
    if (requestedShopId && requestedShopId !== req.user.shopId) fail(403, "You can only access your assigned shop.");
    if (!req.user.shopId) fail(403, "This account has no assigned shop.");
    return req.user.shopId;
  }
  if (!requestedShopId) fail(400, "A shop must be selected.");
  const [rows] = await pool.execute("SELECT id FROM shops WHERE id = ?", [requestedShopId]);
  if (!rows.length) fail(404, "Shop not found.");
  return requestedShopId;
}

async function requireEntityAccess(req, table, id) {
  const [rows] = await pool.execute(`SELECT id, shop_id FROM \`${table}\` WHERE id = ?`, [id]);
  const row = rows[0];
  if (!row) fail(404, "Record not found.");
  await checkShopAccess(req, row.shop_id);
  return row;
}

function inputText(value, label, { required = false, max = 500 } = {}) {
  const text = String(value ?? "").trim();
  if (required && !text) fail(400, `${label} is required.`);
  if (text.length > max) fail(400, `${label} is too long.`);
  return text;
}

function inputPinCode(value) {
  try {
    return normalizePinCode(inputText(value, "PIN code", { max: 6 }));
  } catch (error) {
    fail(400, error.message);
  }
}

function inputNumber(value, label, { min = 0, allowEmpty = false } = {}) {
  if (allowEmpty && (value === "" || value === null || value === undefined)) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min) fail(400, `${label} must be a valid number.`);
  return parsed;
}

function validDate(value, label) {
  const text = inputText(value, label, { required: true, max: 10 });
  const parsed = new Date(`${text}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    fail(400, `${label} must be a valid date.`);
  }
  return text;
}

const entityConfigs = {
  customer: {
    table: "customers",
    fields: [
      ["name", "name", "text", true],
      ["address", "address", "text", false],
      ["pinCode", "pin_code", "pin", false],
      ["phone", "phone", "text", false],
      ["email", "email", "text", false],
      ["pan", "pan", "text", false],
      ["gstin", "gstin", "text", false],
      ["dob", "date_of_birth", "date", false],
    ],
  },
  staff: {
    table: "staff",
    fields: [
      ["name", "name", "text", true],
      ["address", "address", "text", false],
      ["pinCode", "pin_code", "pin", false],
      ["phone", "phone", "text", false],
      ["email", "email", "text", false],
      ["role", "staff_role", "text", false],
      ["joiningDate", "joining_date", "date", false],
      ["salary", "salary", "number", false],
    ],
  },
  product: {
    table: "products",
    fields: [
      ["metal", "metal", "metal", true],
      ["name", "name", "text", true],
      ["purity", "purity", "text", false],
      ["weight", "weight", "number", false],
      ["description", "description", "text", false],
      ["makingPct", "making_pct", "number", false],
      ["otherPct", "other_pct", "number", false],
      ["cgst", "cgst_pct", "number", false],
      ["sgst", "sgst_pct", "number", false],
      ["hsn", "hsn", "text", false],
    ],
  },
};

function normalizeEntityValue(body, [key, column, type, required]) {
  const raw = body[key];
  if (type === "metal") {
    if (raw !== "Gold" && raw !== "Silver") fail(400, "Metal must be Gold or Silver.");
    return [column, raw];
  }
  if (type === "date") {
    return [column, raw ? validDate(raw, key) : null];
  }
  if (type === "pin") return [column, inputPinCode(raw)];
  if (type === "number") return [column, inputNumber(key === "salary" ? raw : raw ?? 0, key, { allowEmpty: key === "salary" })];
  return [column, inputText(raw, key, { required, max: key === "description" || key === "address" ? 2000 : 500 })];
}

async function writeEntity(req, config, id = crypto.randomUUID(), executor = pool) {
  const shopId = await checkShopAccess(req, req.body.shopId);
  const creating = !req.params.id;
  const values = config.fields
    .filter(([key]) => creating || Object.hasOwn(req.body, key))
    .map((field) => normalizeEntityValue(req.body, field));
  const customValues = await readCustomValues(shopId, config.entity, req.body.customValues, creating);
  if (creating) {
    const columns = ["id", "shop_id", ...values.map(([column]) => column), ...customValues.map((item) => item.column_name)];
    const parameters = [id, shopId, ...values.map(([, value]) => value), ...customValues.map((item) => item.value)];
    await executor.execute(
      `INSERT INTO \`${config.table}\` (${columns.map((column) => `\`${column}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      parameters,
    );
  } else {
    const assignments = [...values, ...customValues.map((item) => [item.column_name, item.value])];
    if (!assignments.length) fail(400, "No fields provided.");
    const [result] = await executor.execute(
      `UPDATE \`${config.table}\` SET ${assignments.map(([column]) => `\`${column}\` = ?`).join(", ")} WHERE id = ? AND shop_id = ?`,
      [...assignments.map(([, value]) => value), id, shopId],
    );
    if (!result.affectedRows) fail(404, "Record not found.");
  }
  return id;
}

function toPublicAttribute(definition) {
  return {
    id: definition.id,
    shopId: definition.shop_id,
    entity: definition.entity,
    label: definition.label,
    fieldKey: definition.field_key,
    dataType: definition.data_type,
    required: Boolean(definition.required),
  };
}

async function fetchBootstrap(req, selectedShopId) {
  const [userRows] = await pool.execute(
    "SELECT id, role, shop_id, username, display_name, email, phone FROM users WHERE id = ?",
    [req.user.id],
  );
  const user = mapUser(userRows[0]);
  const targetShopId = user.role === "shopAdmin" ? user.shopId : selectedShopId;
  let shops;
  if (user.role === "superadmin") {
    const [rows] = await pool.query(
      `SELECT s.*, EXISTS(SELECT 1 FROM shop_logos l WHERE l.shop_id = s.id) AS has_logo,
              u.display_name AS admin_name, u.username AS admin_username, u.email AS admin_email, u.phone AS admin_phone
       FROM shops s LEFT JOIN users u ON u.shop_id = s.id AND u.role = 'shopAdmin' ORDER BY s.created_at DESC`,
    );
    shops = rows;
  } else {
    const [rows] = await pool.execute(
      `SELECT s.*, EXISTS(SELECT 1 FROM shop_logos l WHERE l.shop_id = s.id) AS has_logo,
              u.display_name AS admin_name, u.username AS admin_username, u.email AS admin_email, u.phone AS admin_phone
       FROM shops s LEFT JOIN users u ON u.shop_id = s.id AND u.role = 'shopAdmin' WHERE s.id = ?`,
      [user.shopId],
    );
    shops = rows;
  }
  const shopIds = shops.map((shop) => shop.id);
  const selectedShop = shops.find((shop) => shop.id === targetShopId) || shops[0];
  const selected = selectedShop?.id || "";
  const [attributeRows] = shopIds.length
    ? await pool.execute(`SELECT * FROM custom_attributes WHERE shop_id IN (${shopIds.map(() => "?").join(",")}) ORDER BY created_at`, shopIds)
    : [[]];
  const attributes = attributeRows.map(toPublicAttribute);
  const attrsFor = (entity, shopId) => attributeRows.filter((item) => item.entity === entity && item.shop_id === shopId);
  const shopList = shops.map((row) => mapShop(row, attrsFor("shop", row.id)));
  if (!shopIds.length) {
    return { user, shops: shopList, customers: [], staff: [], products: [], invoices: [], rates: null, attributes };
  }
  const placeholders = shopIds.map(() => "?").join(",");
  const [customerRows] = await pool.execute(`SELECT * FROM customers WHERE shop_id IN (${placeholders}) ORDER BY name`, shopIds);
  const [staffRows] = await pool.execute(`SELECT * FROM staff WHERE shop_id IN (${placeholders}) ORDER BY name`, shopIds);
  const [productRows] = await pool.execute(`SELECT * FROM products WHERE shop_id IN (${placeholders}) ORDER BY name`, shopIds);
  const [invoiceRows] = await pool.execute(`SELECT * FROM invoices WHERE shop_id IN (${placeholders}) ORDER BY invoice_date DESC, invoice_number DESC`, shopIds);
  const invoiceIds = invoiceRows.map((invoice) => invoice.id);
  let lineRows = [];
  let paymentRows = [];
  let followUpRows = [];
  if (invoiceIds.length) {
    const invoicePlaceholders = invoiceIds.map(() => "?").join(",");
    [lineRows] = await pool.execute(`SELECT * FROM invoice_items WHERE invoice_id IN (${invoicePlaceholders})`, invoiceIds);
    [paymentRows] = await pool.execute(`SELECT * FROM payments WHERE invoice_id IN (${invoicePlaceholders}) ORDER BY payment_date`, invoiceIds);
    [followUpRows] = await pool.execute(`SELECT * FROM follow_ups WHERE invoice_id IN (${invoicePlaceholders}) ORDER BY follow_up_date`, invoiceIds);
  }
  let rates = null;
  if (selectedShop) {
    const [rateRows] = await pool.execute(
      `SELECT metal, amount_per_gram, source, rate_type, effective_at
       FROM metal_rates WHERE state_name = ? AND city = ?
       ORDER BY effective_at DESC`,
      [selectedShop.state_name, selectedShop.city],
    );
    rates = {};
    for (const row of rateRows) {
      if (!rates[row.metal]) rates[row.metal] = {
        amount: amount(row.amount_per_gram),
        source: row.source,
        type: row.rate_type,
        effectiveAt: row.effective_at,
      };
    }
  }
  return {
    user,
    shops: shopList,
    customers: customerRows.map((row) => mapCustomer(row, attrsFor("customer", row.shop_id))),
    staff: staffRows.map((row) => mapStaff(row, attrsFor("staff", row.shop_id))),
    products: productRows.map((row) => mapProduct(row, attrsFor("product", row.shop_id))),
    invoices: invoiceRows.map((row) => mapInvoice(row, { lines: lineRows, payments: paymentRows, followUps: followUpRows }, attrsFor("invoice", row.shop_id))),
    rates,
    attributes,
    selectedShopId: selected,
  };
}

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && req.get("x-requested-with") !== "XMLHttpRequest") {
    return next(new HttpError(403, "Request verification failed."));
  }
  next();
});
app.use(async (req, _res, next) => {
  const rawToken = sessionToken(req);
  if (!rawToken) return next();
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.role, u.shop_id, u.username, u.display_name, u.email, u.phone,
              s.enabled AS shop_enabled
       FROM auth_sessions a JOIN users u ON u.id = a.user_id
       LEFT JOIN shops s ON s.id = u.shop_id
       WHERE a.token_hash = ? AND a.expires_at > UTC_TIMESTAMP()`,
      [hashToken(rawToken)],
    );
    if (rows[0]) {
      if (rows[0].role === "shopAdmin" && !rows[0].shop_enabled) {
        await pool.execute("DELETE FROM auth_sessions WHERE token_hash = ?", [hashToken(rawToken)]);
      } else {
        req.user = mapUser(rows[0]);
      }
    }
    next();
  } catch (error) {
    next(error);
  }
});
app.use((req, res, next) => {
  res.on("finish", () => {
    if (!req.user || !["POST", "PUT", "PATCH", "DELETE"].includes(req.method) || res.statusCode < 200 || res.statusCode >= 300) return;
    const segments = req.path.split("/").filter(Boolean);
    const entity = segments[1] || "unknown";
    const recordId = segments[2] && !["payments", "follow-ups", "enabled"].includes(segments[2])
      ? segments[2]
      : null;
    const shopId = req.user.shopId || (typeof req.body?.shopId === "string" ? req.body.shopId : null);
    pool.execute(
      "INSERT INTO audit_logs (actor_user_id, actor_role, shop_id, action, entity, record_id) VALUES (?, ?, ?, ?, ?, ?)",
      [req.user.id, req.user.role, shopId, req.method, entity, recordId],
    ).catch((error) => console.error("Could not persist audit log entry.", error));
  });
  next();
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again later." },
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.post("/api/auth/login", authLimiter, async (req, res, next) => {
  try {
    const username = inputText(req.body.username, "Username", { required: true, max: 80 });
    const password = String(req.body.password || "");
    const portal = req.body.portal;
    if (!password || password.length > 200) fail(400, "Enter a valid username and password.");
    if (!["superadmin", "shopAdmin"].includes(portal)) fail(400, "Choose a valid portal.");
    const [rows] = await pool.execute(
      `SELECT u.*, s.enabled AS shop_enabled FROM users u
       LEFT JOIN shops s ON s.id = u.shop_id WHERE u.username = ?`,
      [username],
    );
    const account = rows[0];
    if (!account || account.role !== portal || !(await bcrypt.compare(password, account.password_hash))) {
      fail(401, "Username or password is incorrect for this portal.");
    }
    if (account.role === "shopAdmin" && !account.shop_enabled) fail(403, "This shop is currently disabled.");
    const token = crypto.randomBytes(32).toString("base64url");
    await pool.execute("DELETE FROM auth_sessions WHERE user_id = ? OR expires_at <= UTC_TIMESTAMP()", [account.id]);
    await pool.execute(
      "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR))",
      [hashToken(token), account.id],
    );
    setSessionCookie(res, token);
    res.json({ user: mapUser(account) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/auth/me", requireUser, (req, res) => res.json({ user: req.user }));

app.post("/api/auth/logout", requireUser, async (req, res, next) => {
  try {
    const token = sessionToken(req);
    if (token) await pool.execute("DELETE FROM auth_sessions WHERE token_hash = ?", [hashToken(token)]);
    res.clearCookie("jl_session", { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/bootstrap", requireUser, async (req, res, next) => {
  try {
    if (req.user.role === "superadmin" && req.query.shopId) await checkShopAccess(req, String(req.query.shopId));
    res.json(await fetchBootstrap(req, String(req.query.shopId || req.user.shopId || "")));
  } catch (error) {
    next(error);
  }
});

app.get("/api/shops/:id/logo", requireUser, async (req, res, next) => {
  try {
    const shopId = await checkShopAccess(req, req.params.id);
    const [rows] = await pool.execute("SELECT mime_type, image_data FROM shop_logos WHERE shop_id = ?", [shopId]);
    if (!rows.length) fail(404, "Shop logo not found.");
    res.set({
      "Content-Type": rows[0].mime_type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }).send(rows[0].image_data);
  } catch (error) {
    next(error);
  }
});

app.put(
  "/api/shops/:id/logo",
  requireUser,
  express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "2mb" }),
  async (req, res, next) => {
    try {
      const shopId = await checkShopAccess(req, req.params.id);
      const contentType = String(req.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/png", "image/jpeg", "image/webp"].includes(contentType)) {
        fail(415, "Upload a PNG, JPEG, or WebP logo.");
      }
      if (!Buffer.isBuffer(req.body) || !req.body.length) fail(400, "Choose a non-empty PNG, JPEG, or WebP logo.");
      const detectedType = detectLogoMimeType(req.body);
      if (!detectedType || detectedType !== contentType) fail(415, "Logo content must match a PNG, JPEG, or WebP file.");
      await pool.execute(
        `INSERT INTO shop_logos (shop_id, mime_type, image_data) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), image_data = VALUES(image_data), updated_at = CURRENT_TIMESTAMP`,
        [shopId, detectedType, req.body],
      );
      res.json({ logoUrl: `/api/shops/${shopId}/logo` });
    } catch (error) {
      next(error);
    }
  },
);

app.delete("/api/shops/:id/logo", requireUser, async (req, res, next) => {
  try {
    const shopId = await checkShopAccess(req, req.params.id);
    await pool.execute("DELETE FROM shop_logos WHERE shop_id = ?", [shopId]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/shops", requireUser, requireSuperadmin, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const body = req.body;
    const shopId = crypto.randomUUID();
    const name = inputText(body.name, "Shop name", { required: true, max: 180 });
    const username = inputText(body.adminUsername, "Shop admin username", { required: true, max: 80 });
    const password = String(body.adminPassword || "");
    if (password.length < 12) fail(400, "Set a shop admin password with at least 12 characters.");
    const state = inputText(body.state, "State", { required: true, max: 100 });
    const city = inputText(body.city, "City", { required: true, max: 100 });
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO shops (id, name, description, owner, address, pin_code, phone, email, gstin, pan, state_name, city, country, customer_fields, staff_fields, billing_fields)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shopId, name, inputText(body.description, "Description"), inputText(body.owner, "Owner"),
        inputText(body.address, "Address", { required: true, max: 2000 }), inputPinCode(body.pinCode), inputText(body.phone, "Phone"),
        inputText(body.email, "Email", { max: 254 }), inputText(body.gstin, "GSTIN", { max: 20 }),
        inputText(body.pan, "PAN", { max: 12 }), state, city,
        inputText(body.country || "India", "Country", { max: 100 }),
        JSON.stringify(Array.isArray(body.customerFields) ? body.customerFields.filter((item) => allowedCustomerFields.includes(item)) : allowedCustomerFields),
        JSON.stringify(Array.isArray(body.staffFields) ? body.staffFields.filter((item) => allowedStaffFields.includes(item)) : allowedStaffFields),
        JSON.stringify(Array.isArray(body.billingFields) ? body.billingFields.filter((item) => allowedBillingFields.includes(item)) : allowedBillingFields),
      ],
    );
    await connection.execute(
      "INSERT INTO users (id, role, shop_id, username, display_name, email, phone, password_hash) VALUES (?, 'shopAdmin', ?, ?, ?, ?, ?, ?)",
      [
        crypto.randomUUID(), shopId, username,
        inputText(body.adminName, "Shop admin name", { required: true, max: 180 }),
        inputText(body.adminEmail, "Admin email", { max: 254 }),
        inputText(body.adminPhone, "Admin phone", { max: 40 }),
        await bcrypt.hash(password, 12),
      ],
    );
    await connection.commit();
    res.status(201).json({ id: shopId });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.patch("/api/shops/:id", requireUser, requireSuperadmin, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const body = req.body;
    const [shops] = await connection.execute("SELECT id FROM shops WHERE id = ?", [req.params.id]);
    if (!shops.length) fail(404, "Shop not found.");
    const fields = [
      ["name", inputText(body.name, "Shop name", { required: true, max: 180 })],
      ["description", inputText(body.description, "Description")],
      ["owner", inputText(body.owner, "Owner")],
      ["address", inputText(body.address, "Address", { required: true, max: 2000 })],
      ["pin_code", inputPinCode(body.pinCode)],
      ["phone", inputText(body.phone, "Phone", { max: 40 })],
      ["email", inputText(body.email, "Email", { max: 254 })],
      ["gstin", inputText(body.gstin, "GSTIN", { max: 20 })],
      ["pan", inputText(body.pan, "PAN", { max: 12 })],
      ["state_name", inputText(body.state, "State", { required: true, max: 100 })],
      ["city", inputText(body.city, "City", { required: true, max: 100 })],
      ["country", inputText(body.country || "India", "Country", { max: 100 })],
      ["customer_fields", JSON.stringify(Array.isArray(body.customerFields) ? body.customerFields.filter((item) => allowedCustomerFields.includes(item)) : [])],
      ["staff_fields", JSON.stringify(Array.isArray(body.staffFields) ? body.staffFields.filter((item) => allowedStaffFields.includes(item)) : [])],
      ["billing_fields", JSON.stringify(Array.isArray(body.billingFields) ? body.billingFields.filter((item) => allowedBillingFields.includes(item)) : [])],
    ];
    const customValues = await readCustomValues(req.params.id, "shop", body.customValues, false);
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE shops SET ${fields.map(([column]) => `\`${column}\` = ?`).join(", ")} WHERE id = ?`,
      [...fields.map(([, value]) => value), req.params.id],
    );
    for (const item of customValues) {
      await connection.execute(`UPDATE shops SET \`${item.column_name}\` = ? WHERE id = ?`, [item.value, req.params.id]);
    }
    const [users] = await connection.execute("SELECT id FROM users WHERE shop_id = ? AND role = 'shopAdmin'", [req.params.id]);
    const adminName = inputText(body.adminName, "Shop admin name", { required: true, max: 180 });
    const adminUsername = inputText(body.adminUsername, "Shop admin username", { required: true, max: 80 });
    const password = String(body.adminPassword || "");
    if (users.length) {
      await connection.execute(
        "UPDATE users SET username = ?, display_name = ?, email = ?, phone = ? WHERE id = ?",
        [adminUsername, adminName, inputText(body.adminEmail, "Admin email", { max: 254 }), inputText(body.adminPhone, "Admin phone", { max: 40 }), users[0].id],
      );
      if (password) {
        if (password.length < 12) fail(400, "A new shop admin password must contain at least 12 characters.");
        await connection.execute("UPDATE users SET password_hash = ? WHERE id = ?", [await bcrypt.hash(password, 12), users[0].id]);
      }
    } else {
      if (password.length < 12) fail(400, "Set a shop admin password with at least 12 characters.");
      await connection.execute(
        "INSERT INTO users (id, role, shop_id, username, display_name, email, phone, password_hash) VALUES (?, 'shopAdmin', ?, ?, ?, ?, ?, ?)",
        [crypto.randomUUID(), req.params.id, adminUsername, adminName, inputText(body.adminEmail, "Admin email"), inputText(body.adminPhone, "Admin phone"), await bcrypt.hash(password, 12)],
      );
    }
    await connection.commit();
    res.json({ id: req.params.id });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.patch("/api/shops/:id/enabled", requireUser, requireSuperadmin, async (req, res, next) => {
  try {
    if (typeof req.body.enabled !== "boolean") fail(400, "Enabled must be true or false.");
    const [result] = await pool.execute("UPDATE shops SET enabled = ? WHERE id = ?", [req.body.enabled, req.params.id]);
    if (!result.affectedRows) fail(404, "Shop not found.");
    if (!req.body.enabled) await pool.execute("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE shop_id = ?)", [req.params.id]);
    res.json({ enabled: req.body.enabled });
  } catch (error) {
    next(error);
  }
});

for (const entity of Object.keys(entityConfigs)) {
  const config = { ...entityConfigs[entity], entity };
  const resource = { customer: "customers", staff: "staff", product: "products" }[entity];
  app.post(`/api/${resource}`, requireUser, async (req, res, next) => {
    try {
      const id = await writeEntity(req, config);
      res.status(201).json({ id });
    } catch (error) {
      next(error);
    }
  });
  app.patch(`/api/${resource}/:id`, requireUser, async (req, res, next) => {
    try {
      await requireEntityAccess(req, config.table, req.params.id);
      const id = await writeEntity(req, config, req.params.id);
      res.json({ id });
    } catch (error) {
      next(error);
    }
  });
}

for (const entity of ["customer", "product"]) {
  const config = { ...entityConfigs[entity], entity };
  const resource = entity === "customer" ? "customers" : "products";
  app.post(`/api/${resource}/bulk`, requireUser, async (req, res, next) => {
    let connection;
    let transactionStarted = false;
    try {
      connection = await pool.getConnection();
      const shopId = await checkShopAccess(req, req.body.shopId);
      const records = req.body.records;
      if (!Array.isArray(records) || records.length < 1 || records.length > 500) {
        fail(400, "Upload between 1 and 500 records per import.");
      }
      await connection.beginTransaction();
      transactionStarted = true;
      for (let index = 0; index < records.length; index += 1) {
        const record = records[index];
        if (!record || typeof record !== "object" || Array.isArray(record)) {
          fail(400, `Row ${index + 1}: expected a CSV record.`);
        }
        try {
          await writeEntity(
            { ...req, body: { ...record, shopId }, params: {} },
            config,
            undefined,
            connection,
          );
        } catch (error) {
          if (error instanceof HttpError) fail(error.status, `Row ${index + 1}: ${error.message}`);
          if (error?.code === "ER_DUP_ENTRY") fail(409, `Row ${index + 1}: a duplicate value was found.`);
          throw error;
        }
      }
      await connection.commit();
      transactionStarted = false;
      res.status(201).json({ imported: records.length });
    } catch (error) {
      if (connection && transactionStarted) await connection.rollback();
      next(error);
    } finally {
      connection?.release();
    }
  });
}

app.get("/api/customers/:id/transactions", requireUser, async (req, res, next) => {
  try {
    const access = await requireEntityAccess(req, "customers", req.params.id);
    const [customerRows] = await pool.execute("SELECT * FROM customers WHERE id = ? AND shop_id = ?", [req.params.id, access.shop_id]);
    const customer = customerRows[0];
    const [invoiceRows] = await pool.execute(
      "SELECT * FROM invoices WHERE customer_id = ? AND shop_id = ? ORDER BY invoice_date DESC, invoice_number DESC",
      [customer.id, access.shop_id],
    );
    const invoiceIds = invoiceRows.map((invoice) => invoice.id);
    let lineRows = [];
    let paymentRows = [];
    let followUpRows = [];
    if (invoiceIds.length) {
      const placeholders = invoiceIds.map(() => "?").join(",");
      [lineRows] = await pool.execute(`SELECT * FROM invoice_items WHERE invoice_id IN (${placeholders})`, invoiceIds);
      [paymentRows] = await pool.execute(`SELECT * FROM payments WHERE invoice_id IN (${placeholders}) ORDER BY payment_date`, invoiceIds);
      [followUpRows] = await pool.execute(`SELECT * FROM follow_ups WHERE invoice_id IN (${placeholders}) ORDER BY follow_up_date`, invoiceIds);
    }
    const invoiceAttributes = await loadAttributes(access.shop_id, "invoice");
    const customerAttributes = await loadAttributes(access.shop_id, "customer");
    res.json({
      customer: mapCustomer(customer, customerAttributes),
      transactions: invoiceRows.map((row) => mapInvoice(
        row,
        { lines: lineRows, payments: paymentRows, followUps: followUpRows },
        invoiceAttributes,
      )),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/attributes", requireUser, requireSuperadmin, async (req, res, next) => {
  try {
    const shopId = String(req.body.shopId || "");
    await checkShopAccess(req, shopId);
    const entity = String(req.body.entity || "");
    if (!Object.hasOwn(customEntityTables, entity)) fail(400, "Choose a supported entity.");
    const label = inputText(req.body.label, "Attribute name", { required: true, max: 80 });
    const fieldKey = fieldKeyFromLabel(label);
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(fieldKey)) fail(400, "Attribute name must contain at least one letter or number.");
    const dataType = String(req.body.dataType || "");
    if (!Object.hasOwn(attributeSqlTypes, dataType)) fail(400, "Choose a supported data type.");
    const id = crypto.randomUUID();
    const columnName = `custom_${id.replaceAll("-", "")}`;
    const table = customEntityTables[entity];
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        "INSERT INTO custom_attributes (id, shop_id, entity, label, field_key, data_type, required, column_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [id, shopId, entity, label, fieldKey, dataType, Boolean(req.body.required), columnName],
      );
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${columnName}\` ${attributeSqlTypes[dataType]} NULL`);
      await connection.commit();
      res.status(201).json({ id, shopId, entity, label, fieldKey, dataType, required: Boolean(req.body.required) });
    } catch (error) {
      await connection.rollback();
      try {
        await connection.execute("DELETE FROM custom_attributes WHERE id = ?", [id]);
      } catch (cleanupError) {
        console.error("Could not remove failed custom attribute metadata.", cleanupError);
      }
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    next(error);
  }
});

app.delete("/api/attributes/:id", requireUser, requireSuperadmin, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT id, shop_id, entity, column_name FROM custom_attributes WHERE id = ?",
      [req.params.id],
    );
    const attribute = rows[0];
    if (!attribute) fail(404, "Custom attribute not found.");
    await checkShopAccess(req, attribute.shop_id);
    const table = customEntityTables[attribute.entity];
    const expectedColumn = `custom_${attribute.id.replaceAll("-", "")}`;
    if (!table || attribute.column_name !== expectedColumn) fail(500, "Custom attribute schema metadata is invalid.");
    const [columns] = await pool.execute(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [table, attribute.column_name],
    );
    if (columns.length) await pool.query(`ALTER TABLE \`${table}\` DROP COLUMN \`${attribute.column_name}\``);
    const [result] = await pool.execute(
      "DELETE FROM custom_attributes WHERE id = ? AND shop_id = ?",
      [attribute.id, attribute.shop_id],
    );
    if (!result.affectedRows) fail(409, "Custom attribute changed before it could be deleted.");
    res.json({ id: attribute.id });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rates", requireUser, async (req, res, next) => {
  try {
    const shopId = await checkShopAccess(req, req.body.shopId);
    const metal = req.body.metal;
    if (!["Gold", "Silver"].includes(metal)) fail(400, "Metal must be Gold or Silver.");
    const rate = inputNumber(req.body.amount, "Rate", { min: 0.01 });
    const [rows] = await pool.execute("SELECT state_name, city FROM shops WHERE id = ?", [shopId]);
    const shop = rows[0];
    await pool.execute(
      "INSERT INTO metal_rates (id, shop_id, metal, state_name, city, amount_per_gram, source, rate_type, effective_at) VALUES (?, ?, ?, ?, ?, ?, 'Manual entry', 'manual', UTC_TIMESTAMP())",
      [crypto.randomUUID(), shopId, metal, shop.state_name, shop.city, rate],
    );
    res.status(201).json({ metal, amount: rate, type: "manual", state: shop.state_name, city: shop.city });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rates/live", requireUser, async (req, res, next) => {
  try {
    const shopId = await checkShopAccess(req, req.body.shopId);
    const [rows] = await pool.execute("SELECT state_name, city FROM shops WHERE id = ?", [shopId]);
    const shop = rows[0];
    const configuredUrl = process.env.METAL_RATES_URL;
    if (!configuredUrl) fail(503, "No live metal-rate provider is configured. Enter a manual rate or configure METAL_RATES_URL.");
    const url = new URL(configuredUrl);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) {
      fail(503, "The configured metal-rate provider must use HTTPS.");
    }
    let rates;
    let source;
    if (url.hostname === "api.gold-api.com" && url.pathname.replace(/\/+$/, "") === "/price") {
      const gramsPerTroyOunce = 31.1034768;
      const results = await Promise.all(
        [["Gold", "XAU"], ["Silver", "XAG"]].map(async ([metal, symbol]) => {
          const endpoint = new URL(`${symbol}/INR`, `${url.href.replace(/\/?$/, "/")}`);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          let providerResponse;
          try {
            providerResponse = await fetch(endpoint, { signal: controller.signal });
          } finally {
            clearTimeout(timer);
          }
          if (!providerResponse.ok) fail(502, `Gold-API.com returned HTTP ${providerResponse.status}.`);
          const payload = await providerResponse.json();
          const ouncePrice = Number(payload?.price);
          if (payload?.symbol !== symbol || payload?.currency !== "INR" || !Number.isFinite(ouncePrice) || ouncePrice <= 0) {
            fail(502, `Gold-API.com returned an invalid INR ${metal} quote.`);
          }
          return [metal, ouncePrice / gramsPerTroyOunce];
        }),
      );
      rates = Object.fromEntries(results);
      source = "Gold-API.com global spot quote (INR)";
    } else {
      url.searchParams.set("state", shop.state_name);
      url.searchParams.set("city", shop.city);
      url.searchParams.set("currency", "INR");
      url.searchParams.set("unit", "gram");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let providerResponse;
      try {
        providerResponse = await fetch(url, {
          headers: process.env.METAL_RATES_API_KEY ? { Authorization: `Bearer ${process.env.METAL_RATES_API_KEY}` } : {},
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!providerResponse.ok) fail(502, `Metal-rate provider returned HTTP ${providerResponse.status}.`);
      const payload = await providerResponse.json();
      rates = payload?.rates;
      source = inputText(payload.source || new URL(configuredUrl).host, "Rate source", { required: true, max: 180 });
    }
    if (!rates || !Number.isFinite(Number(rates.Gold)) || !Number.isFinite(Number(rates.Silver)) || Number(rates.Gold) <= 0 || Number(rates.Silver) <= 0) {
      fail(502, "Metal-rate provider returned invalid Gold/Silver rates.");
    }
    for (const metal of ["Gold", "Silver"]) {
      await pool.execute(
        "INSERT INTO metal_rates (id, shop_id, metal, state_name, city, amount_per_gram, source, rate_type, effective_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'live', UTC_TIMESTAMP())",
        [crypto.randomUUID(), shopId, metal, shop.state_name, shop.city, Number(rates[metal]), source],
      );
    }
    res.json({ rates: { Gold: Number(rates.Gold), Silver: Number(rates.Silver) }, source, state: shop.state_name, city: shop.city });
  } catch (error) {
    next(error);
  }
});

app.post("/api/invoices", requireUser, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const body = req.body;
    const shopId = await checkShopAccess(req, body.shopId);
    const customerId = inputText(body.customerId, "Customer", { required: true, max: 36 });
    const [customers] = await connection.execute("SELECT * FROM customers WHERE id = ? AND shop_id = ?", [customerId, shopId]);
    if (!customers.length) fail(400, "Choose a customer from this shop.");
    if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 100) fail(400, "An invoice must contain between 1 and 100 items.");
    const [shops] = await connection.execute("SELECT * FROM shops WHERE id = ?", [shopId]);
    const shop = shops[0];
    const customer = customers[0];
    const invoiceDate = validDate(body.date, "Invoice date");
    const attrs = await readCustomValues(shopId, "invoice", body.customValues, true);
    const calculatedLines = body.lines.map((item) => {
      let result;
      try {
        result = calculateInvoiceLine(item);
      } catch (error) {
        fail(400, error.message);
      }
      const metal = item.metal;
      if (!["Gold", "Silver"].includes(metal)) fail(400, "Invoice item metal must be Gold or Silver.");
      const productId = item.productId ? String(item.productId) : null;
      return {
        id: crypto.randomUUID(),
        productId,
        metal,
        name: inputText(item.name, "Item name", { required: true, max: 180 }),
        description: inputText(item.description, "Item description", { max: 2000 }),
        purity: inputText(item.purity, "Purity", { required: true, max: 40 }),
        weight: Number(item.weight),
        rate: Number(item.rate),
        makingPct: Number(item.makingPct),
        otherPct: Number(item.otherPct),
        cgst: Number(item.cgst),
        sgst: Number(item.sgst),
        hsn: inputText(item.hsn, "HSN/SAC", { max: 30 }),
        result,
      };
    });
    const total = roundMoney(calculatedLines.reduce((sum, item) => sum + item.result.total, 0));
    const cgstTotal = roundMoney(calculatedLines.reduce((sum, item) => sum + item.result.cgstAmount, 0));
    const sgstTotal = roundMoney(calculatedLines.reduce((sum, item) => sum + item.result.sgstAmount, 0));
    await connection.beginTransaction();
    await connection.execute("SELECT id FROM shops WHERE id = ? FOR UPDATE", [shopId]);
    const year = invoiceDate.slice(0, 4);
    const [numberRows] = await connection.execute(
      "SELECT COUNT(*) AS count FROM invoices WHERE shop_id = ? AND invoice_date >= ? AND invoice_date < ?",
      [shopId, `${year}-01-01`, `${Number(year) + 1}-01-01`],
    );
    const invoiceNumber = `${year}-${String(Number(numberRows[0].count) + 1).padStart(4, "0")}`;
    const invoiceId = crypto.randomUUID();
    const invoiceColumns = [
      "id", "shop_id", "invoice_number", "invoice_date", "customer_id", "customer_name", "customer_address",
      "customer_phone", "customer_pan", "customer_gstin", "shop_name", "shop_address", "shop_owner",
      "shop_phone", "shop_email", "shop_gstin", "shop_pan", "total", "cgst_total", "sgst_total",
      ...attrs.map((item) => item.column_name),
    ];
    const invoiceValues = [
      invoiceId, shopId, invoiceNumber, invoiceDate, customerId, customer.name, customer.address,
      customer.phone, customer.pan, customer.gstin, shop.name, shop.address, shop.owner,
      shop.phone, shop.email, shop.gstin, shop.pan, total, cgstTotal, sgstTotal,
      ...attrs.map((item) => item.value),
    ];
    await connection.execute(
      `INSERT INTO invoices (${invoiceColumns.map((column) => `\`${column}\``).join(", ")}) VALUES (${invoiceColumns.map(() => "?").join(", ")})`,
      invoiceValues,
    );
    for (const item of calculatedLines) {
      if (item.productId) {
        const [products] = await connection.execute("SELECT id FROM products WHERE id = ? AND shop_id = ?", [item.productId, shopId]);
        if (!products.length) fail(400, "An invoice product does not belong to this shop.");
      }
      const r = item.result;
      await connection.execute(
        `INSERT INTO invoice_items
          (id, invoice_id, product_id, metal, name, description, purity, weight, rate, making_pct, other_pct, cgst_pct, sgst_pct, hsn, metal_value, making_amount, other_amount, cgst_amount, sgst_amount, total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id, invoiceId, item.productId, item.metal, item.name, item.description, item.purity,
          item.weight, item.rate, item.makingPct, item.otherPct, item.cgst, item.sgst, item.hsn,
          r.metalValue, r.making, r.other, r.cgstAmount, r.sgstAmount, r.total,
        ],
      );
    }
    await connection.commit();
    res.status(201).json({ id: invoiceId, number: invoiceNumber, total });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.post("/api/invoices/:id/payments", requireUser, async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute("SELECT * FROM invoices WHERE id = ? FOR UPDATE", [req.params.id]);
    const invoice = rows[0];
    if (!invoice) fail(404, "Invoice not found.");
    await checkShopAccess(req, invoice.shop_id);
    const paymentAmount = roundMoney(inputNumber(req.body.amount, "Payment amount", { min: 0.01 }));
    const method = String(req.body.method || "");
    if (!paymentMethods.includes(method)) fail(400, "Choose a valid payment method.");
    const [sumRows] = await connection.execute("SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = ?", [invoice.id]);
    const balance = roundMoney(amount(invoice.total) - amount(sumRows[0].paid));
    if (paymentAmount > balance) fail(400, "Payment cannot exceed the remaining balance.");
    const paymentDate = validDate(req.body.date, "Payment date");
    const paymentId = crypto.randomUUID();
    await connection.execute(
      "INSERT INTO payments (id, invoice_id, payment_date, amount, method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [paymentId, invoice.id, paymentDate, paymentAmount, method, inputText(req.body.reference, "Reference", { max: 180 }), inputText(req.body.note, "Note", { max: 2000 })],
    );
    if (paymentAmount === balance) {
      await connection.execute(
        "UPDATE follow_ups SET status = 'resolved', completed_at = ? WHERE invoice_id = ? AND status = 'scheduled'",
        [paymentDate, invoice.id],
      );
    }
    await connection.commit();
    res.status(201).json({ id: paymentId });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.post("/api/invoices/:id/follow-ups", requireUser, async (req, res, next) => {
  try {
    const [rows] = await pool.execute("SELECT id, shop_id FROM invoices WHERE id = ?", [req.params.id]);
    if (!rows.length) fail(404, "Invoice not found.");
    await checkShopAccess(req, rows[0].shop_id);
    const date = validDate(req.body.date, "Follow-up date");
    const id = crypto.randomUUID();
    await pool.execute(
      "INSERT INTO follow_ups (id, invoice_id, follow_up_date, note) VALUES (?, ?, ?, ?)",
      [id, req.params.id, date, inputText(req.body.note, "Follow-up note", { required: true, max: 2000 })],
    );
    res.status(201).json({ id });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/invoices/:invoiceId/follow-ups/:followUpId", requireUser, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      "SELECT f.id, f.status, i.shop_id FROM follow_ups f JOIN invoices i ON i.id = f.invoice_id WHERE f.id = ? AND f.invoice_id = ?",
      [req.params.followUpId, req.params.invoiceId],
    );
    if (!rows.length) fail(404, "Follow-up not found.");
    await checkShopAccess(req, rows[0].shop_id);
    if (rows[0].status !== "scheduled") fail(409, "Only scheduled follow-ups can be completed.");
    await pool.execute(
      "UPDATE follow_ups SET status = 'completed', completed_at = UTC_DATE() WHERE id = ?",
      [req.params.followUpId],
    );
    res.json({ id: req.params.followUpId, status: "completed" });
  } catch (error) {
    next(error);
  }
});

app.use("/api", (_req, _res, next) => next(new HttpError(404, "API route not found.")));

app.get("/healthz", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use(express.static(path.join(rootDirectory, "dist")));
app.get("*", (_req, res, next) => {
  res.sendFile(path.join(rootDirectory, "dist", "index.html"), (error) => {
    if (error) next(new HttpError(404, "Build the web app with npm run build before using the production server."));
  });
});

app.use((error, _req, res, _next) => {
  if (error?.status === 413 || error?.type === "entity.too.large") {
    return res.status(413).json({ error: "The uploaded logo must be 2 MB or smaller." });
  }
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error?.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "That value is already in use." });
  if (error?.code === "ER_NO_SUCH_TABLE") return res.status(503).json({ error: "Database schema is not ready." });
  console.error("API request failed.", error);
  res.status(500).json({ error: "The request could not be completed." });
});

async function bootstrapSuperadmin() {
  const username = String(process.env.SUPERADMIN_USERNAME || "superadmin").trim();
  const password = String(process.env.SUPERADMIN_PASSWORD || "");
  if (password.length < 12) throw new Error("Set SUPERADMIN_PASSWORD (at least 12 characters) in .env before starting the server.");
  const [rows] = await pool.execute("SELECT id FROM users WHERE role = 'superadmin' AND username = ?", [username]);
  if (!rows.length) {
    await pool.execute(
      "INSERT INTO users (id, role, username, display_name, password_hash) VALUES (?, 'superadmin', ?, 'Platform administrator', ?)",
      [crypto.randomUUID(), username, await bcrypt.hash(password, 12)],
    );
  }
}

await initializeDatabase();
await bootstrapSuperadmin();
app.listen(port, "0.0.0.0", () => {
  console.log(`JewelLedger API listening on port ${port}`);
});

process.on("SIGINT", async () => {
  await pool.end();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});
