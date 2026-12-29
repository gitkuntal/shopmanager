import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeftRight,
  BadgeIndianRupee,
  Building2,
  Check,
  CircleHelp,
  Download,
  FileUp,
  FileText,
  Gem,
  LayoutDashboard,
  Menu,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Store,
  Users,
  Wallet,
} from "lucide-react";
import Papa from "papaparse";

type Role = "superadmin" | "shopAdmin";
type Page = "overview" | "shops" | "customers" | "staff" | "products" | "invoices" | "payments" | "settings";
type Metal = "Gold" | "Silver";
type CustomAttribute = {
  id: string;
  shopId: string;
  entity: "shop" | "customer" | "staff" | "product" | "invoice";
  label: string;
  fieldKey: string;
  dataType: "text" | "number" | "date" | "boolean";
  required: boolean;
};
type User = { id: string; role: Role; shopId: string | null; name: string; username: string };
type Shop = {
  id: string; name: string; description: string; owner: string; address: string; pinCode: string; phone: string;
  email: string; gstin: string; pan: string; state: string; city: string; country: string;
  logoUrl: string;
  enabled: boolean; adminName: string; adminUsername: string; adminEmail: string; adminPhone: string;
  customerFields: string[]; staffFields: string[]; billingFields: string[];
  customValues: Record<string, unknown>;
};
type Customer = {
  id: string; shopId: string; name: string; address: string; pinCode: string; phone: string; email: string;
  pan: string; gstin: string; dob: string; customValues: Record<string, unknown>;
};
type Staff = {
  id: string; shopId: string; name: string; address: string; pinCode: string; phone: string; email: string;
  role: string; joiningDate: string; salary: number | ""; customValues: Record<string, unknown>;
};
type Product = {
  id: string; shopId: string; metal: Metal; name: string; purity: string; weight: number;
  description: string; makingPct: number; otherPct: number; cgst: number; sgst: number;
  hsn: string; customValues: Record<string, unknown>;
};
type LineItem = Omit<Product, "id" | "shopId" | "customValues"> & { id: string; productId: string; rate: number };
type Payment = { id: string; date: string; amount: number; method: string; reference: string; note: string };
type FollowUp = { id: string; date: string; note: string; status: "scheduled" | "completed" | "resolved"; completedAt?: string };
type Invoice = {
  id: string; shopId: string; number: string; date: string; customerId: string; customerName: string;
  customerAddress: string; customerPhone: string; customerPan: string; customerGstin: string;
  shopName: string; shopAddress: string; shopOwner: string; shopPhone: string; shopEmail: string;
  shopGstin: string; shopPan: string; lines: LineItem[]; total: number; cgstTotal: number;
  sgstTotal: number; payments: Payment[]; followUps: FollowUp[]; customValues: Record<string, unknown>;
};
type Rate = { amount: number; source: string; type: "live" | "manual"; effectiveAt: string };
type Workspace = {
  user: User; shops: Shop[]; customers: Customer[]; staff: Staff[]; products: Product[];
  invoices: Invoice[]; rates: Partial<Record<Metal, Rate>>; attributes: CustomAttribute[];
  selectedShopId: string;
};
type InvoiceLineInput = {
  id: string; productId: string; metal: Metal; name: string; description: string; purity: string;
  weight: number; rate: number; makingPct: number; otherPct: number; cgst: number; sgst: number; hsn: string;
};
type BulkImportKind = "customer" | "product";

function portalForPath(pathname: string): Role {
  return pathname.replace(/\/+$/, "") === "/shop-admin/login" ? "shopAdmin" : "superadmin";
}

function loginPathForRole(role: Role): string {
  return role === "shopAdmin" ? "/shop-admin/login" : "/superadmin/login";
}

const customerFieldOptions = ["Address", "Phone", "Email", "PAN", "GSTIN", "Date of birth"];
const staffFieldOptions = ["Address", "Phone", "Email", "Role", "Joining date", "Salary"];
const billingFieldOptions = ["HSN/SAC code", "CGST", "SGST", "Making charge", "Other charge"];
async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  if (options.method && !["GET", "HEAD"].includes(options.method.toUpperCase())) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }
  const response = await fetch(path, { ...options, headers, credentials: "same-origin" });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "The request could not be completed.");
  return result as T;
}

function rateForPurity(metal: Metal, purity: string, baseRate: number): number {
  const value = Number(purity.match(/\d+(?:\.\d+)?/)?.[0]);
  if (!Number.isFinite(value) || value <= 0 || !baseRate) return baseRate || 0;
  const factor = metal === "Gold"
    ? (value <= 24 ? value / 24 : value / 1000)
    : (value > 24 ? value / 1000 : value / 100);
  return Math.round(baseRate * factor * 100) / 100;
}

function currency(value: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value || 0);
}

function dateLabel(value: string): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    .format(new Date(`${value.slice(0, 10)}T00:00:00`));
}

function invoiceBalance(invoice: Invoice): number {
  const paid = invoice.payments.reduce((sum, payment) => sum + payment.amount, 0);
  return Math.max(0, Math.round((invoice.total - paid) * 100) / 100);
}

function lineTotal(line: InvoiceLineInput): number {
  const metal = line.weight * line.rate;
  const taxable = metal * (1 + (line.makingPct + line.otherPct) / 100);
  return taxable * (1 + (line.cgst + line.sgst) / 100);
}

function combineCustomValues(form: HTMLFormElement, attributes: CustomAttribute[]) {
  const data = new FormData(form);
  const customValues: Record<string, unknown> = {};
  for (const attribute of attributes) {
    const name = `custom_${attribute.fieldKey}`;
    const raw = data.get(name);
    if (attribute.dataType === "boolean") {
      customValues[attribute.fieldKey] = raw === "on";
    } else if (attribute.dataType === "number") {
      customValues[attribute.fieldKey] = raw === "" || raw === null ? "" : Number(raw);
    } else {
      customValues[attribute.fieldKey] = raw ?? "";
    }
    data.delete(name);
  }
  return { values: Object.fromEntries(data.entries()), customValues };
}

function amountWords(amount: number): string {
  const units = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const underHundred = (n: number) => n < 20 ? units[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${units[n % 10]}` : ""}`;
  const absoluteAmount = Math.abs(amount);
  const totalPaise = Math.round(absoluteAmount * 100);
  const whole = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  if (!whole && !paise) return "Zero Rupees only";
  let remaining = whole;
  const groups = [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const;
  const words: string[] = [];
  for (const [size, label] of groups) {
    const count = Math.floor(remaining / size);
    if (count) {
      words.push(`${underHundred(count)} ${label}`);
      remaining %= size;
    }
  }
  if (remaining) words.push(underHundred(remaining));
  const rupees = whole ? `${words.join(" ")} Rupees` : "";
  const paiseWords = paise ? `${underHundred(paise)} Paise` : "";
  return `${[rupees, paiseWords].filter(Boolean).join(" and ")} only`;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "JL";
}

function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [portal, setPortal] = useState<Role>(() => portalForPath(window.location.pathname));
  const [page, setPage] = useState<Page>("overview");
  const [selectedShopId, setSelectedShopId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [modal, setModal] = useState<"shop" | "customer" | "staff" | "product" | "invoice" | "payment" | "followup" | "history" | "attribute" | null>(null);
  const [editing, setEditing] = useState<Shop | Customer | Staff | Product | null>(null);
  const [dialogInvoice, setDialogInvoice] = useState<Invoice | null>(null);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [invoiceLines, setInvoiceLines] = useState<InvoiceLineInput[]>([]);
  const [rateError, setRateError] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bulkType, setBulkType] = useState<BulkImportKind | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerTransactions, setCustomerTransactions] = useState<Invoice[]>([]);
  const [customerDetailsLoading, setCustomerDetailsLoading] = useState(false);
  const [customerDetailsError, setCustomerDetailsError] = useState("");
  const customerRequest = useRef(0);

  const shops = workspace?.shops ?? [];
  const activeShopId = workspace?.user.role === "shopAdmin"
    ? workspace.user.shopId || ""
    : selectedShopId || workspace?.selectedShopId || shops[0]?.id || "";
  const currentShop = shops.find((shop) => shop.id === activeShopId);
  const isSuperadmin = workspace?.user.role === "superadmin";
  const attributes = workspace?.attributes.filter((item) => item.shopId === activeShopId) ?? [];
  const customerAttributes = attributes.filter((item) => item.entity === "customer");
  const staffAttributes = attributes.filter((item) => item.entity === "staff");
  const productAttributes = attributes.filter((item) => item.entity === "product");
  const invoiceAttributes = attributes.filter((item) => item.entity === "invoice");
  const shopAttributes = attributes.filter((item) => item.entity === "shop");
  const customerFields = currentShop?.customerFields ?? customerFieldOptions;
  const staffFields = currentShop?.staffFields ?? staffFieldOptions;
  const billingFields = currentShop?.billingFields ?? billingFieldOptions;
  const customers = workspace?.customers.filter((item) => item.shopId === activeShopId) ?? [];
  const staff = workspace?.staff.filter((item) => item.shopId === activeShopId) ?? [];
  const products = workspace?.products.filter((item) => item.shopId === activeShopId) ?? [];
  const invoices = (workspace?.invoices.filter((item) => !isSuperadmin || item.shopId === activeShopId) ?? [])
    .sort((a, b) => b.date.localeCompare(a.date));
  const rates = workspace?.rates ?? {};

  async function reload(shopId = activeShopId): Promise<Workspace> {
    const query = shopId ? `?shopId=${encodeURIComponent(shopId)}` : "";
    const data = await api<Workspace>(`/api/bootstrap${query}`);
    setWorkspace(data);
    if (data.selectedShopId) setSelectedShopId(data.selectedShopId);
    return data;
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await api<{ user: User }>("/api/auth/me");
        const initialQuery = result.user.shopId ? `?shopId=${encodeURIComponent(result.user.shopId)}` : "";
        let data = await api<Workspace>(`/api/bootstrap${initialQuery}`);
        const initialShopId = result.user.shopId || data.shops[0]?.id || "";
        if (initialShopId && initialShopId !== data.selectedShopId) {
          data = await api<Workspace>(`/api/bootstrap?shopId=${encodeURIComponent(initialShopId)}`);
        }
        if (!cancelled) {
          setWorkspace(data);
          setSelectedShopId(data.selectedShopId || data.shops[0]?.id || "");
        }
      } catch {
        if (!cancelled) setWorkspace(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function perform<T>(path: string, method: string, body: unknown, success: string, refreshShop = activeShopId): Promise<T | null> {
    setBusy(true);
    setError("");
    try {
      const result = await api<T>(path, { method, body: JSON.stringify(body) });
      await reload(refreshShop);
      setNotice(success);
      return result;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "The request could not be completed.";
      setError(message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const result = await api<{ user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          portal,
          username: String(form.get("username") || ""),
          password: String(form.get("password") || ""),
        }),
      });
      const shopId = result.user.shopId || "";
      const query = shopId ? `?shopId=${encodeURIComponent(shopId)}` : "";
      let data = await api<Workspace>(`/api/bootstrap${query}`);
      const initialShopId = shopId || data.shops[0]?.id || "";
      if (initialShopId && initialShopId !== data.selectedShopId) {
        data = await api<Workspace>(`/api/bootstrap?shopId=${encodeURIComponent(initialShopId)}`);
      }
      setWorkspace(data);
      setSelectedShopId(data.selectedShopId || data.shops[0]?.id || "");
      setPage("overview");
    } catch (reason) {
      setLoginError(reason instanceof Error ? reason.message : "Unable to sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const loginRole = workspace?.user.role ?? portal;
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
    } finally {
      setPortal(loginRole);
      setWorkspace(null);
      setSelectedShopId("");
      setPage("overview");
      window.history.replaceState(null, "", loginPathForRole(loginRole));
    }
  }

  async function saveShop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const form = event.currentTarget;
    const { values, customValues } = combineCustomValues(form, shopAttributes);
    const customerFields = new FormData(form).getAll("customerFields").map(String);
    const staffFields = new FormData(form).getAll("staffFields").map(String);
    const billingFields = new FormData(form).getAll("billingFields").map(String);
    const editingShop = editing as Shop | null;
    const body = { ...values, customValues, customerFields, staffFields, billingFields };
    if (editingShop) {
      const saved = await perform(`/api/shops/${editingShop.id}`, "PATCH", body, "Shop details saved.");
      if (saved) setModal(null);
      return;
    }
    setBusy(true);
    try {
      const created = await api<{ id: string }>("/api/shops", { method: "POST", body: JSON.stringify(body) });
      setSelectedShopId(created.id);
      await reload(created.id);
      setNotice("Shop and shop-admin account created.");
      setModal(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to create shop.");
    } finally {
      setBusy(false);
    }
  }

  function saveEntity(
    event: FormEvent<HTMLFormElement>,
    kind: "customer" | "staff" | "product",
    attrs: CustomAttribute[],
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const { values, customValues } = combineCustomValues(form, attrs);
    const record = editing as Customer | Staff | Product | null;
    const pathKind = kind === "product" ? "products" : kind === "staff" ? "staff" : "customers";
    const body: Record<string, unknown> = { ...values, customValues, shopId: activeShopId };
    for (const key of ["weight", "makingPct", "otherPct", "cgst", "sgst", "salary"]) {
      if (key in body && body[key] !== "") body[key] = Number(body[key]);
    }
    const path = record ? `/api/${pathKind}/${record.id}` : `/api/${pathKind}`;
    void perform(path, record ? "PATCH" : "POST", body, `${kind[0].toUpperCase()}${kind.slice(1)} ${record ? "updated" : "added"}.`)
      .then((result) => { if (result) setModal(null); });
  }

  async function toggleShop(shop: Shop) {
    const result = await perform(
      `/api/shops/${shop.id}/enabled`,
      "PATCH",
      { enabled: !shop.enabled },
      `${shop.name} ${shop.enabled ? "disabled" : "enabled"}.`,
    );
    if (result) setError("");
  }

  async function openCustomerDetails(customer: Customer) {
    const requestId = ++customerRequest.current;
    setSelectedCustomer(customer);
    setCustomerTransactions([]);
    setCustomerDetailsError("");
    setCustomerDetailsLoading(true);
    try {
      const details = await api<{ customer: Customer; transactions: Invoice[] }>(
        `/api/customers/${customer.id}/transactions`,
      );
      if (requestId !== customerRequest.current) return;
      setSelectedCustomer(details.customer);
      setCustomerTransactions(details.transactions);
    } catch (reason) {
      if (requestId === customerRequest.current) {
        setCustomerDetailsError(reason instanceof Error ? reason.message : "Could not load customer history.");
      }
    } finally {
      if (requestId === customerRequest.current) setCustomerDetailsLoading(false);
    }
  }

  function closeCustomerDetails() {
    customerRequest.current += 1;
    setSelectedCustomer(null);
  }

  async function importRecords(kind: BulkImportKind, records: Record<string, unknown>[]) {
    const resource = kind === "customer" ? "customers" : "products";
    const result = await perform<{ imported: number }>(
      `/api/${resource}/bulk`,
      "POST",
      { shopId: activeShopId, records },
      `${records.length} ${kind}${records.length === 1 ? "" : "s"} imported.`,
    );
    if (result) setBulkType(null);
    return Boolean(result);
  }

  async function saveAttribute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const result = await perform("/api/attributes", "POST", {
      ...values,
      shopId: activeShopId,
      required: values.required === "on",
    }, "Custom attribute added and database schema updated.");
    if (result) setModal(null);
  }

  async function deleteAttribute(attribute: CustomAttribute) {
    if (!window.confirm(`Delete "${attribute.label}" and permanently remove its saved values from this shop?`)) return;
    await perform(`/api/attributes/${attribute.id}`, "DELETE", { shopId: activeShopId }, `${attribute.label} and its saved values were deleted.`);
  }

  async function uploadShopLogo(file: File) {
    if (!currentShop) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError("Choose a PNG, JPEG, or WebP logo no larger than 2 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api<{ logoUrl: string }>(`/api/shops/${currentShop.id}/logo`, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      await reload(activeShopId);
      setNotice("Shop logo uploaded.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Shop logo could not be uploaded.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteShopLogo() {
    if (!currentShop || !window.confirm("Remove the uploaded shop logo?")) return;
    await perform(`/api/shops/${currentShop.id}/logo`, "DELETE", { shopId: currentShop.id }, "Shop logo removed.");
  }

  async function saveRate(event: FormEvent<HTMLFormElement>, metal: Metal) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await perform("/api/rates", "POST", {
      shopId: activeShopId,
      metal,
      amount: Number(form.get("amount")),
    }, `${metal} rate saved for ${currentShop?.city}, ${currentShop?.state}.`);
    if (result) setModal(null);
  }

  async function refreshLiveRates() {
    if (!currentShop) return;
    setRateError("");
    setBusy(true);
    try {
      await api("/api/rates/live", { method: "POST", body: JSON.stringify({ shopId: activeShopId }) });
      await reload(activeShopId);
      setNotice(`Live rates refreshed for ${currentShop.city}, ${currentShop.state}.`);
    } catch (reason) {
      setRateError(reason instanceof Error ? reason.message : "Live rates could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  function blankLine(): InvoiceLineInput {
    return {
      id: crypto.randomUUID(), productId: "", metal: "Gold", name: "", description: "", purity: "22K",
      weight: 0, rate: rateForPurity("Gold", "22K", rates.Gold?.amount || 0), makingPct: 10, otherPct: 1, cgst: 1.5, sgst: 1.5, hsn: "7113",
    };
  }

  function openInvoice() {
    setInvoiceLines([blankLine()]);
    setModal("invoice");
  }

  function patchInvoiceLine(id: string, patch: Partial<InvoiceLineInput>) {
    setInvoiceLines((lines) => lines.map((line) => line.id === id ? { ...line, ...patch } : line));
  }

  function applyProduct(id: string, productId: string) {
    if (!productId) {
      patchInvoiceLine(id, { productId: "" });
      return;
    }
    const product = products.find((item) => item.id === productId);
    if (!product) return;
    patchInvoiceLine(id, {
      productId, metal: product.metal, name: product.name, description: product.description,
      purity: product.purity, weight: product.weight,
      rate: rateForPurity(product.metal, product.purity, rates[product.metal]?.amount || 0),
      makingPct: product.makingPct, otherPct: product.otherPct, cgst: product.cgst, sgst: product.sgst, hsn: product.hsn,
    });
  }

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { values, customValues } = combineCustomValues(form, invoiceAttributes);
    const result = await perform<{ id: string; number: string }>("/api/invoices", "POST", {
      shopId: activeShopId,
      customerId: values.customerId,
      date: values.date,
      customValues,
      lines: invoiceLines,
    }, "Invoice created and saved.");
    if (result) {
      setModal(null);
      const freshWorkspace = await reload(activeShopId);
      const created = freshWorkspace.invoices.find((item) => item.id === result.id);
      if (created) setPrintInvoice(created);
    }
  }

  async function submitInvoiceAction(event: FormEvent<HTMLFormElement>, type: "payment" | "followup") {
    event.preventDefault();
    if (!dialogInvoice) return;
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const result = await perform(
      `/api/invoices/${dialogInvoice.id}/${type === "payment" ? "payments" : "follow-ups"}`,
      "POST",
      values,
      type === "payment" ? "Payment recorded." : "Follow-up scheduled.",
    );
    if (result) setModal(null);
  }

  async function completeFollowUp(invoice: Invoice, followUp: FollowUp) {
    const result = await perform(
      `/api/invoices/${invoice.id}/follow-ups/${followUp.id}`,
      "PATCH",
      {},
      "Follow-up marked complete.",
    );
    if (!result) return;
    const freshWorkspace = await reload(activeShopId);
    const updated = freshWorkspace.invoices.find((item) => item.id === invoice.id);
    if (updated) setDialogInvoice(updated);
  }

  function openEditor(kind: "shop" | "customer" | "staff" | "product", record?: Shop | Customer | Staff | Product) {
    setEditing(record ?? null);
    setError("");
    setModal(kind);
  }

  if (loading) return <div className="app-loading"><Gem size={25} /> Loading JewelLedger…</div>;
  if (!workspace) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-lockup auth-brand"><div className="brand-mark"><Gem size={20} /></div><div className="brand-name">Jewel<span>Ledger</span><small>SHOP MANAGER</small></div></div>
          <p className="eyebrow">{portal === "superadmin" ? "SUPERADMIN PORTAL" : "SHOP ADMIN PORTAL"}</p>
          <h1>{portal === "superadmin" ? "Superadmin sign in" : "Shop admin sign in"}</h1>
          <p className="auth-copy">Sign in to {portal === "superadmin" ? "manage shops and administrators" : "manage your assigned shop"}.</p>
          <form onSubmit={signIn} className="stack-form">
            <label className="field-label">Username<input name="username" autoComplete="username" required /></label>
            <label className="field-label">Password<input name="password" type="password" autoComplete="current-password" required /></label>
            {loginError && <div className="alert error">{loginError}</div>}
            <button className="button button-primary full-button" disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
          </form>
          <p className="auth-foot"><ShieldCheck size={14} /> Credentials are checked by the server.</p>
          <a className="auth-portal-link" href={loginPathForRole(portal === "superadmin" ? "shopAdmin" : "superadmin")}>
            Sign in to the {portal === "superadmin" ? "shop-admin" : "superadmin"} portal
          </a>
        </section>
      </main>
    );
  }

  const nav: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    ...(isSuperadmin ? [{ id: "shops" as const, label: "Shops", icon: Store }] : []),
    { id: "customers", label: "Customers", icon: Users },
    { id: "staff", label: "Staff", icon: Users },
    { id: "products", label: "Products & rates", icon: Gem },
    { id: "invoices", label: "Tax invoices", icon: FileText },
    { id: "payments", label: "Payments", icon: Wallet },
    { id: "settings", label: isSuperadmin ? "Shop settings" : "Shop details", icon: Settings },
  ];
  const normalizedSearch = search.trim().toLowerCase();
  const filteredCustomers = customers.filter((item) => `${item.name} ${item.pinCode} ${item.phone} ${item.email} ${item.pan}`.toLowerCase().includes(normalizedSearch));
  const filteredProducts = products.filter((item) => `${item.name} ${item.description} ${item.metal}`.toLowerCase().includes(normalizedSearch));
  const filteredInvoices = invoices.filter((item) => `${item.number} ${item.customerName}`.toLowerCase().includes(normalizedSearch));
  const payable = invoices.filter((item) => invoiceBalance(item) > 0);
  const monthlyInvoices = invoices.filter((item) => item.date.slice(0, 7) === new Date().toISOString().slice(0, 7));
  const monthlyRevenue = monthlyInvoices.reduce((sum, item) => sum + item.total, 0);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="brand-lockup"><div className={`brand-mark ${!isSuperadmin && currentShop?.logoUrl ? "brand-mark-image" : ""}`}>{!isSuperadmin && currentShop?.logoUrl ? <img src={currentShop.logoUrl} alt={`${currentShop.name} logo`} /> : <Gem size={20} />}</div><div className="brand-name">Jewel<span>Ledger</span><small>SHOP MANAGER</small></div></div>
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace-switcher"><div className="workspace-icon">{isSuperadmin ? <ShieldCheck size={16} /> : <Store size={16} />}</div><div className="workspace-meta"><span>{isSuperadmin ? "Platform admin" : "Shop workspace"}</span><strong>{isSuperadmin ? "Superadmin" : currentShop?.name}</strong></div></div>
        <nav className="primary-nav">{nav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-link ${page === id ? "active" : ""}`} onClick={() => { setPage(id); setSearch(""); setMobileNavOpen(false); }}><Icon size={18} /><span>{label}</span>{id === "payments" && <span className="nav-count">{payable.length}</span>}</button>)}</nav>
        <div className="sidebar-bottom"><div className="help-card"><CircleHelp size={16} /><strong>Need a hand?</strong><span>Keep your shop records up to date.</span></div><div className="sidebar-user"><div className="avatar">{initials(workspace.user.name)}</div><div className="user-details"><strong>{workspace.user.name}</strong><span>{isSuperadmin ? "Superadmin" : "Shop admin"}</span></div></div></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={19} /></button><div className="breadcrumb"><span>{isSuperadmin ? "JewelLedger" : currentShop?.name}</span><span className="breadcrumb-slash">/</span><strong>{nav.find((item) => item.id === page)?.label}</strong></div></div>
          <div className="topbar-right">
            {isSuperadmin && shops.length > 0 && <label className="top-shop-select"><Store size={14} /><select value={activeShopId} onChange={(event) => { setSelectedShopId(event.target.value); void reload(event.target.value); }} aria-label="Selected shop">{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>}
            <span className="today-date">{new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" }).format(new Date())}</span>
            <button className="button button-secondary logout-button" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button>
          </div>
        </header>

        <div className="page-body">
          <div className="page-heading">
            <div><div className="eyebrow">{isSuperadmin ? "PLATFORM ADMINISTRATION" : "YOUR SHOP WORKSPACE"}</div><h1>{nav.find((item) => item.id === page)?.label}</h1><p>{currentShop ? `${currentShop.name} · ${currentShop.city}, ${currentShop.state}` : "Manage your jewellery business."}</p></div>
            <div className="heading-actions">
              {page === "shops" && isSuperadmin && <button className="button button-primary" onClick={() => openEditor("shop")}><Plus size={16} /> Add a shop</button>}
              {page === "customers" && <><button className="button button-secondary" onClick={() => setBulkType(bulkType === "customer" ? null : "customer")}><FileUp size={15} /> Bulk import</button><button className="button button-primary" onClick={() => openEditor("customer")}><Plus size={16} /> Add customer</button></>}
              {page === "staff" && <button className="button button-primary" onClick={() => openEditor("staff")}><Plus size={16} /> Add staff</button>}
              {page === "products" && <><button className="button button-secondary" onClick={() => setBulkType(bulkType === "product" ? null : "product")}><FileUp size={15} /> Bulk import</button><button className="button button-primary" onClick={() => openEditor("product")}><Plus size={16} /> Add product</button></>}
              {page === "invoices" && <button className="button button-primary" onClick={openInvoice}><Plus size={16} /> Create invoice</button>}
            </div>
          </div>
          {error && <div className="alert error"><span>{error}</span><button onClick={() => setError("")}>Dismiss</button></div>}
          {bulkType && ((bulkType === "customer" && page === "customers") || (bulkType === "product" && page === "products")) && currentShop && <BulkImportPanel kind={bulkType} shopName={currentShop.name} attributes={bulkType === "customer" ? customerAttributes : productAttributes} busy={busy} onCancel={() => setBulkType(null)} onImport={(records) => importRecords(bulkType, records)} />}

          {page === "overview" && (
            <section>
              <div className="welcome-banner"><div><span className="eyebrow">YOUR JEWELLERY BUSINESS, IN GOOD HANDS</span><h2>Good day, {workspace.user.name.split(" ")[0]}.</h2><p>{isSuperadmin ? "A clear view across your managed shops." : "Your shop is ready for another beautiful day."}</p></div><div className="welcome-art"><Gem size={62} strokeWidth={1} /></div></div>
              <div className="stat-grid">
                {isSuperadmin && <Stat label="Registered shops" value={String(shops.length)} detail={`${shops.filter((shop) => shop.enabled).length} enabled`} icon={<Building2 size={18} />} />}
                <Stat label="Customers" value={String(customers.length)} detail="In this shop" icon={<Users size={18} />} />
                <Stat label="Invoices this month" value={String(monthlyInvoices.length)} detail={`${invoices.length} total`} icon={<FileText size={18} />} />
                <Stat label="Revenue this month" value={currency(monthlyRevenue)} detail={`${payable.length} invoices with balance`} icon={<BadgeIndianRupee size={18} />} />
              </div>
              {currentShop && <section className="content-card rate-overview"><div><div className="card-title"><Gem size={18} /><h2>Location-based metal rates</h2></div><p>Rates for {currentShop.city}, {currentShop.state}</p></div><RateSummary metal="Gold" rate={rates.Gold} /><RateSummary metal="Silver" rate={rates.Silver} /><button className="button button-secondary" onClick={() => setPage("products")}>Manage rates</button></section>}
              <section className="content-card section-card"><div className="table-toolbar"><div className="table-caption"><strong>Recent invoices</strong><span>Latest billing activity</span></div><button className="text-button" onClick={() => setPage("invoices")}>View all <ArrowLeftRight size={14} /></button></div><InvoiceTable invoices={invoices.slice(0, 5)} onHistory={(invoice) => { setDialogInvoice(invoice); setModal("history"); }} onPrint={setPrintInvoice} /></section>
            </section>
          )}

          {page === "shops" && isSuperadmin && (
            <section className="content-card"><div className="table-toolbar"><div className="table-caption"><strong>All shops</strong><span>{shops.length} registered businesses</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search shops…" /></div><div className="table-scroll"><table className="data-table"><thead><tr><th>SHOP</th><th>LOCATION</th><th>SHOP ADMIN</th><th>STATUS</th><th /></tr></thead><tbody>{shops.filter((shop) => `${shop.name} ${shop.city} ${shop.state} ${shop.pinCode}`.toLowerCase().includes(normalizedSearch)).map((shop) => <tr key={shop.id}><td><strong>{shop.name}</strong><small>{shop.owner}</small></td><td>{shop.city}, {shop.state}<small>PIN {shop.pinCode || "—"}</small></td><td>{shop.adminName}<small>{shop.adminUsername}</small></td><td><span className={`status ${shop.enabled ? "enabled" : "disabled"}`}>{shop.enabled ? "Enabled" : "Disabled"}</span></td><td className="row-actions"><button className="button button-table" onClick={() => openEditor("shop", shop)}>Edit</button><button className="button button-table" onClick={() => void toggleShop(shop)}>{shop.enabled ? "Disable" : "Enable"}</button></td></tr>)}</tbody></table></div></section>
          )}

          {page === "customers" && <section className="content-card"><div className="table-toolbar"><div className="table-caption"><strong>Customer directory</strong><span>{customers.length} customers</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, PAN…" /></div><div className="table-scroll"><table className="data-table"><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>ADDRESS / PIN</th><th>PAN / GSTIN</th><th /></tr></thead><tbody>{filteredCustomers.map((customer) => <tr key={customer.id}><td><button className="customer-name-link" onClick={() => void openCustomerDetails(customer)}>{customer.name}</button><small>{customer.email || "No email"}</small></td><td>{customer.phone || "—"}</td><td>{customer.address || "—"}<small>PIN {customer.pinCode || "—"}</small></td><td>{customer.pan || "—"}<small>{customer.gstin || "No GSTIN"}</small></td><td><button className="button button-table" onClick={() => openEditor("customer", customer)}>Edit</button></td></tr>)}</tbody></table>{filteredCustomers.length === 0 && <div className="empty-state">No customers found.</div>}</div></section>}

          {page === "staff" && <section className="content-card"><div className="table-toolbar"><div className="table-caption"><strong>Staff directory</strong><span>{staff.length} staff records</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search staff…" /></div><div className="table-scroll"><table className="data-table"><thead><tr><th>STAFF MEMBER</th><th>ROLE</th><th>CONTACT</th><th>JOINED</th><th /></tr></thead><tbody>{staff.filter((item) => `${item.name} ${item.role} ${item.email} ${item.pinCode}`.toLowerCase().includes(normalizedSearch)).map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.address} · PIN {item.pinCode || "—"}</small></td><td>{item.role || "—"}</td><td>{item.phone}<small>{item.email}</small></td><td>{dateLabel(item.joiningDate)}</td><td><button className="button button-table" onClick={() => openEditor("staff", item)}>Edit</button></td></tr>)}</tbody></table></div></section>}

          {page === "products" && currentShop && (
            <>
              <section className="content-card rate-panel">
                <div className="rate-panel-heading"><div><div className="card-title"><Gem size={18} /><h2>Gold & silver rates</h2></div><p>Rate source: {rates.Gold?.source || rates.Silver?.source || "not set"} · INR per gram · {currentShop.city}, {currentShop.state}</p></div><button className="button button-secondary" onClick={() => void refreshLiveRates()} disabled={busy}><RefreshCw size={15} /> Refresh live rates</button></div>
                {rateError && <div className="alert error">{rateError}</div>}
                <div className="rate-list"><RateEditor metal="Gold" rate={rates.Gold} onSave={(event) => void saveRate(event, "Gold")} /><RateEditor metal="Silver" rate={rates.Silver} onSave={(event) => void saveRate(event, "Silver")} /></div>
                <p className="muted-note">Gold-API.com provides free global INR spot benchmarks, converted to per gram; it does not include state/city retail premiums. Enter a manual rate to reflect local pricing.</p>
              </section>
              <section className="content-card section-card"><div className="table-toolbar"><div className="table-caption"><strong>Product catalogue</strong><span>{products.length} products</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search products…" /></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>METAL / PURITY</th><th>WEIGHT</th><th>HSN</th><th>CHARGES</th><th>RATE / GRAM</th><th /></tr></thead><tbody>{filteredProducts.map((product) => <tr key={product.id}><td><strong>{product.name}</strong><small>{product.description}</small></td><td>{product.metal} · {product.purity}</td><td>{product.weight.toFixed(3)} g</td><td>{product.hsn}</td><td>{product.makingPct}% making · {product.otherPct}% other</td><td>{currency(rateForPurity(product.metal, product.purity, rates[product.metal]?.amount || 0))}</td><td><button className="button button-table" onClick={() => openEditor("product", product)}>Edit</button></td></tr>)}</tbody></table></div></section>
            </>
          )}

          {page === "invoices" && <section className="content-card"><div className="table-toolbar"><div className="table-caption"><strong>Tax invoices</strong><span>{invoices.length} invoices</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search invoice or customer…" /></div><InvoiceTable invoices={filteredInvoices} onHistory={(invoice) => { setDialogInvoice(invoice); setModal("history"); }} onPrint={setPrintInvoice} /></section>}

          {page === "payments" && <section className="content-card"><div className="table-toolbar"><div className="table-caption"><strong>Payments & follow-ups</strong><span>{payable.length} invoices with balance</span></div><SearchInput value={search} onChange={setSearch} placeholder="Search invoices…" /></div><div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>TOTAL</th><th>PAID</th><th>BALANCE</th><th>NEXT FOLLOW-UP</th><th /></tr></thead><tbody>{invoices.filter((invoice) => `${invoice.number} ${invoice.customerName}`.toLowerCase().includes(normalizedSearch)).map((invoice) => { const paid = invoice.total - invoiceBalance(invoice); const next = invoice.followUps.find((item) => item.status === "scheduled"); return <tr key={invoice.id}><td><strong>{invoice.number}</strong><small>{dateLabel(invoice.date)}</small></td><td>{invoice.customerName}</td><td>{currency(invoice.total)}</td><td>{currency(paid)}</td><td><strong>{currency(invoiceBalance(invoice))}</strong></td><td>{next ? dateLabel(next.date) : "—"}</td><td className="row-actions">{invoiceBalance(invoice) > 0 && <button className="button button-table" onClick={() => { setDialogInvoice(invoice); setModal("payment"); }}>Record payment</button>}<button className="button button-table" onClick={() => { setDialogInvoice(invoice); setModal("followup"); }}>Follow-up</button><button className="button button-table" onClick={() => { setDialogInvoice(invoice); setModal("history"); }}>History</button></td></tr>; })}</tbody></table></div></section>}

          {page === "settings" && currentShop && <SettingsPanel shop={currentShop} isSuperadmin={Boolean(isSuperadmin)} busy={busy} onEdit={() => openEditor("shop", currentShop)} onAddAttribute={() => { setModal("attribute"); setError(""); }} onDeleteAttribute={(attribute) => void deleteAttribute(attribute)} onUploadLogo={(file) => void uploadShopLogo(file)} onDeleteLogo={() => void deleteShopLogo()} attributes={attributes} />}
        </div>

        <footer className="page-footer"><span>© {new Date().getFullYear()} JewelLedger</span><span><span className="footer-dot" /> Server-backed · MySQL</span><span>Shop data is isolated by account permissions</span></footer>
      </main>

      {modal === "shop" && isSuperadmin && <Modal title={editing ? "Edit shop" : "Add a shop"} onClose={() => setModal(null)}><form className="stack-form" onSubmit={saveShop}>
        <div className="form-grid">
          <Field name="name" label="Shop name" required defaultValue={(editing as Shop)?.name} />
          <Field name="owner" label="Owner" defaultValue={(editing as Shop)?.owner} />
          <Field name="description" label="Description" defaultValue={(editing as Shop)?.description} />
          <Field name="state" label="State" required defaultValue={(editing as Shop)?.state} />
          <Field name="city" label="City" required defaultValue={(editing as Shop)?.city} />
          <Field name="pinCode" label="PIN code" defaultValue={(editing as Shop)?.pinCode} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="postal-code" />
          <Field name="country" label="Country" defaultValue={(editing as Shop)?.country || "India"} />
          <Field name="phone" label="Phone" defaultValue={(editing as Shop)?.phone} />
          <Field name="email" label="Email" type="email" defaultValue={(editing as Shop)?.email} />
          <Field name="gstin" label="GSTIN" defaultValue={(editing as Shop)?.gstin} />
          <Field name="pan" label="PAN" defaultValue={(editing as Shop)?.pan} />
          <Field name="address" label="Address" wide defaultValue={(editing as Shop)?.address} />
        </div>
        <FormSection title="Shop admin" description="Each shop has one separately authenticated admin account.">
          <div className="form-grid">
            <Field name="adminName" label="Admin name" required defaultValue={(editing as Shop)?.adminName} />
            <Field name="adminUsername" label="Username" required defaultValue={(editing as Shop)?.adminUsername} />
            <Field name="adminEmail" label="Admin email" type="email" defaultValue={(editing as Shop)?.adminEmail} />
            <Field name="adminPhone" label="Admin phone" defaultValue={(editing as Shop)?.adminPhone} />
            <Field name="adminPassword" label={editing ? "New password (optional)" : "Initial password"} type="password" required={!editing} minLength={12} autoComplete="new-password" />
          </div>
        </FormSection>
        <FormSection title="Configurable fields" description="Default fields shown on records for this shop.">
          <CheckGroup name="customerFields" label="Customer fields" options={customerFieldOptions} selected={(editing as Shop)?.customerFields ?? customerFieldOptions} />
          <CheckGroup name="staffFields" label="Staff fields" options={staffFieldOptions} selected={(editing as Shop)?.staffFields ?? staffFieldOptions} />
          <CheckGroup name="billingFields" label="Billing fields" options={billingFieldOptions} selected={(editing as Shop)?.billingFields ?? billingFieldOptions} />
        </FormSection>
        <CustomInputs attributes={shopAttributes} values={(editing as Shop)?.customValues} />
        <ModalActions busy={busy} onCancel={() => setModal(null)} label={editing ? "Save shop" : "Create shop"} />
      </form></Modal>}

      {modal === "customer" && <EntityModal title={editing ? "Edit customer" : "Add customer"} onClose={() => setModal(null)} onSubmit={(event) => saveEntity(event, "customer", customerAttributes)} busy={busy}>
        <div className="form-grid"><Field name="name" label="Customer name" required defaultValue={(editing as Customer)?.name} />
          <Field name="pinCode" label="PIN code" defaultValue={(editing as Customer)?.pinCode} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="postal-code" />
          {customerFields.includes("Phone") && <Field name="phone" label="Phone" defaultValue={(editing as Customer)?.phone} />}
          {customerFields.includes("Email") && <Field name="email" label="Email" type="email" defaultValue={(editing as Customer)?.email} />}
          {customerFields.includes("Date of birth") && <Field name="dob" label="Date of birth" type="date" defaultValue={(editing as Customer)?.dob} />}
          {customerFields.includes("PAN") && <Field name="pan" label="PAN" defaultValue={(editing as Customer)?.pan} />}
          {customerFields.includes("GSTIN") && <Field name="gstin" label="GSTIN" defaultValue={(editing as Customer)?.gstin} />}
          {customerFields.includes("Address") && <Field name="address" label="Address" wide defaultValue={(editing as Customer)?.address} />}
        </div><CustomInputs attributes={customerAttributes} values={(editing as Customer)?.customValues} />
      </EntityModal>}

      {modal === "staff" && <EntityModal title={editing ? "Edit staff record" : "Add staff"} onClose={() => setModal(null)} onSubmit={(event) => saveEntity(event, "staff", staffAttributes)} busy={busy}>
        <div className="form-grid"><Field name="name" label="Staff name" required defaultValue={(editing as Staff)?.name} />
          <Field name="pinCode" label="PIN code" defaultValue={(editing as Staff)?.pinCode} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="postal-code" />
          {staffFields.includes("Role") && <Field name="role" label="Role" defaultValue={(editing as Staff)?.role} />}
          {staffFields.includes("Phone") && <Field name="phone" label="Phone" defaultValue={(editing as Staff)?.phone} />}
          {staffFields.includes("Email") && <Field name="email" label="Email" type="email" defaultValue={(editing as Staff)?.email} />}
          {staffFields.includes("Joining date") && <Field name="joiningDate" label="Joining date" type="date" defaultValue={(editing as Staff)?.joiningDate} />}
          {staffFields.includes("Salary") && <Field name="salary" label="Salary" type="number" min="0" step="0.01" defaultValue={(editing as Staff)?.salary} />}
          {staffFields.includes("Address") && <Field name="address" label="Address" wide defaultValue={(editing as Staff)?.address} />}
        </div><CustomInputs attributes={staffAttributes} values={(editing as Staff)?.customValues} />
      </EntityModal>}

      {modal === "product" && <EntityModal title={editing ? "Edit product" : "Add product"} onClose={() => setModal(null)} onSubmit={(event) => saveEntity(event, "product", productAttributes)} busy={busy}>
        <div className="form-grid"><Field name="name" label="Product name" required defaultValue={(editing as Product)?.name} />
          <label className="field-label">Metal<select name="metal" defaultValue={(editing as Product)?.metal ?? "Gold"}><option>Gold</option><option>Silver</option></select></label>
          <Field name="purity" label="Purity" defaultValue={(editing as Product)?.purity ?? "22K"} />
          <WeightFields name="weight" value={(editing as Product)?.weight ?? 0} />
          <Field name="hsn" label="HSN/SAC code" defaultValue={(editing as Product)?.hsn ?? "7113"} />
          <Field name="makingPct" label="Making charge (%)" type="number" min="0" step="0.1" defaultValue={(editing as Product)?.makingPct ?? 10} />
          <Field name="otherPct" label="Other charge (%)" type="number" min="0" step="0.1" defaultValue={(editing as Product)?.otherPct ?? 1} />
          <Field name="cgst" label="CGST (%)" type="number" min="0" step="0.1" defaultValue={(editing as Product)?.cgst ?? 1.5} />
          <Field name="sgst" label="SGST (%)" type="number" min="0" step="0.1" defaultValue={(editing as Product)?.sgst ?? 1.5} />
          <Field name="description" label="Description" wide defaultValue={(editing as Product)?.description} />
        </div><CustomInputs attributes={productAttributes} values={(editing as Product)?.customValues} />
      </EntityModal>}

      {modal === "invoice" && currentShop && <Modal title="Create tax invoice" onClose={() => setModal(null)} wide><form className="stack-form" onSubmit={createInvoice}>
        <div className="form-grid"><label className="field-label">Customer<select name="customerId" required defaultValue=""><option value="" disabled>Select a customer</option>{customers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name} · {customer.phone}</option>)}</select></label><Field name="date" label="Invoice date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /></div>
        {customers.length === 0 && <div className="alert">Add a customer to this shop before creating an invoice.</div>}
        <div className="form-section-heading"><div><strong>Invoice items</strong><span>Metal value, charges and GST are calculated by the server.</span></div><button className="text-button" type="button" onClick={() => setInvoiceLines((items) => [...items, blankLine()])}><Plus size={14} /> Add item</button></div>
        {invoiceLines.map((line, index) => <div className="line-form" key={line.id}><div className="line-title"><strong>Item {index + 1}</strong><span>Estimated total {currency(lineTotal(line))}</span>{invoiceLines.length > 1 && <button type="button" className="text-button" onClick={() => setInvoiceLines((items) => items.filter((item) => item.id !== line.id))}>Remove</button>}</div>
          <label className="field-label">Saved product<select value={line.productId} onChange={(event) => applyProduct(line.id, event.target.value)}><option value="">Custom item</option>{products.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.metal} {product.purity}</option>)}</select></label>
          <div className="form-grid">
            <TextControl label="Item name" value={line.name} onChange={(name) => patchInvoiceLine(line.id, { name })} required />
            <label className="field-label">Metal<select value={line.metal} onChange={(event) => { const metal = event.target.value as Metal; const purity = metal === "Gold" ? "22K" : "925"; patchInvoiceLine(line.id, { metal, purity, rate: rateForPurity(metal, purity, rates[metal]?.amount || 0) }); }}><option>Gold</option><option>Silver</option></select></label>
            <TextControl label="Purity" value={line.purity} onChange={(purity) => patchInvoiceLine(line.id, { purity, rate: rateForPurity(line.metal, purity, rates[line.metal]?.amount || 0) })} />
            <WeightFields name={`invoice_weight_${line.id}`} value={line.weight} onChange={(weight) => patchInvoiceLine(line.id, { weight })} />
            <NumberControl label="Rate (₹ / gram)" value={line.rate} step="0.01" onChange={(rate) => patchInvoiceLine(line.id, { rate })} />
            {billingFields.includes("Making charge") && <NumberControl label="Making (%)" value={line.makingPct} step="0.1" onChange={(makingPct) => patchInvoiceLine(line.id, { makingPct })} />}
            {billingFields.includes("Other charge") && <NumberControl label="Other (%)" value={line.otherPct} step="0.1" onChange={(otherPct) => patchInvoiceLine(line.id, { otherPct })} />}
            {billingFields.includes("CGST") && <NumberControl label="CGST (%)" value={line.cgst} step="0.1" onChange={(cgst) => patchInvoiceLine(line.id, { cgst })} />}
            {billingFields.includes("SGST") && <NumberControl label="SGST (%)" value={line.sgst} step="0.1" onChange={(sgst) => patchInvoiceLine(line.id, { sgst })} />}
            {billingFields.includes("HSN/SAC code") && <TextControl label="HSN/SAC" value={line.hsn} onChange={(hsn) => patchInvoiceLine(line.id, { hsn })} />}
            <TextControl label="Description" value={line.description} onChange={(description) => patchInvoiceLine(line.id, { description })} wide />
          </div>
        </div>)}
        <div className="invoice-total"><span>Estimated invoice total</span><strong>{currency(invoiceLines.reduce((sum, item) => sum + lineTotal(item), 0))}</strong></div>
        <CustomInputs attributes={invoiceAttributes} />
        <ModalActions busy={busy} onCancel={() => setModal(null)} label="Create invoice" />
      </form></Modal>}

      {(modal === "payment" || modal === "followup") && dialogInvoice && <Modal title={modal === "payment" ? `Record payment · ${dialogInvoice.number}` : `Schedule follow-up · ${dialogInvoice.number}`} onClose={() => setModal(null)}>
        <form className="stack-form" onSubmit={(event) => void submitInvoiceAction(event, modal)}>
          {modal === "payment" ? <>
            <p className="modal-summary">Outstanding balance <strong>{currency(invoiceBalance(dialogInvoice))}</strong></p>
            <Field name="date" label="Payment date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
            <Field name="amount" label="Amount" type="number" min="0.01" max={invoiceBalance(dialogInvoice)} step="0.01" required defaultValue={invoiceBalance(dialogInvoice).toFixed(2)} />
            <label className="field-label">Method<select name="method"><option>UPI</option><option>Cash</option><option>Bank transfer</option><option>Card</option><option>Cheque</option><option>Other</option></select></label>
            <Field name="reference" label="Reference" /><Field name="note" label="Note" />
          </> : <><Field name="date" label="Follow-up date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} /><Field name="note" label="Reminder note" required /></>}
          <ModalActions busy={busy} onCancel={() => setModal(null)} label={modal === "payment" ? "Save payment" : "Schedule follow-up"} />
        </form>
      </Modal>}

      {modal === "history" && dialogInvoice && <Modal title={`Invoice history · ${dialogInvoice.number}`} onClose={() => setModal(null)} wide>
        <div className="history-layout"><div><h3>Payments</h3>{dialogInvoice.payments.length ? dialogInvoice.payments.map((payment) => <div className="history-item" key={payment.id}><div><strong>{currency(payment.amount)} · {payment.method}</strong><span>{dateLabel(payment.date)} {payment.reference && `· ${payment.reference}`}</span></div><small>{payment.note}</small></div>) : <p className="muted-note">No payments recorded.</p>}</div><div><h3>Follow-ups</h3>{dialogInvoice.followUps.length ? dialogInvoice.followUps.map((followUp) => <div className="history-item" key={followUp.id}><div><strong>{dateLabel(followUp.date)} · {followUp.status}</strong>{followUp.status === "scheduled" && <button className="text-button" onClick={() => void completeFollowUp(dialogInvoice, followUp)}>Mark complete</button>}</div><small>{followUp.note}</small></div>) : <p className="muted-note">No follow-ups recorded.</p>}</div></div>
        <div className="modal-actions"><button className="button button-secondary" onClick={() => setModal("payment")}>Record payment</button><button className="button button-secondary" onClick={() => setModal("followup")}>Schedule follow-up</button><button className="button button-primary" onClick={() => setModal(null)}>Done</button></div>
      </Modal>}

      {modal === "attribute" && isSuperadmin && <Modal title="Add a custom attribute" onClose={() => setModal(null)}><form className="stack-form" onSubmit={(event) => void saveAttribute(event)}>
        <p className="muted-note">Adding an attribute applies a MySQL schema migration to the selected entity table. Existing records are preserved.</p>
        <label className="field-label">Entity<select name="entity"><option value="customer">Customer</option><option value="staff">Staff</option><option value="product">Product</option><option value="invoice">Invoice</option><option value="shop">Shop</option></select></label>
        <Field name="label" label="Attribute name" required maxLength={80} />
        <label className="field-label">Data type<select name="dataType"><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="boolean">Yes / no</option></select></label>
        <label className="checkbox-label"><input name="required" type="checkbox" /> Required for new records</label>
        <ModalActions busy={busy} onCancel={() => setModal(null)} label="Add attribute" />
      </form></Modal>}

      {selectedCustomer && <CustomerDetailsModal
        customer={selectedCustomer}
        transactions={customerTransactions}
        loading={customerDetailsLoading}
        error={customerDetailsError}
        onClose={closeCustomerDetails}
      />}
      {printInvoice && <PrintInvoice invoice={printInvoice} shopLogoUrl={shops.find((shop) => shop.id === printInvoice.shopId)?.logoUrl} onClose={() => setPrintInvoice(null)} />}
      {notice && <div className="toast-message"><Check size={15} />{notice}</div>}
    </div>
  );
}

function Stat({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: ReactNode }) {
  return <div className="stat-card"><div className="stat-card-top"><span className="stat-icon">{icon}</span><span className="stat-period">CURRENT</span></div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><small className="stat-detail">{detail}</small></div>;
}

function BulkImportPanel({
  kind,
  shopName,
  attributes,
  busy,
  onCancel,
  onImport,
}: {
  kind: BulkImportKind;
  shopName: string;
  attributes: CustomAttribute[];
  busy: boolean;
  onCancel: () => void;
  onImport: (records: Record<string, unknown>[]) => Promise<boolean>;
}) {
  const [filename, setFilename] = useState("");
  const [records, setRecords] = useState<Record<string, unknown>[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(false);

  const baseHeaders = kind === "customer"
    ? ["name", "address", "pinCode", "phone", "email", "pan", "gstin", "dob"]
    : ["metal", "name", "purity", "weightGrams", "weightMilligrams", "description", "makingPct", "otherPct", "cgst", "sgst", "hsn"];
  const headers = [...baseHeaders, ...attributes.map((attribute) => attribute.fieldKey)];

  function downloadTemplate() {
    const example = kind === "customer"
      ? ["Example Customer", "Kolkata", "700001", "9000000000", "customer@example.com", "", "", "1990-01-01"]
      : ["Gold", "Example ring", "22K", "5", "250", "Sample product", "10", "1", "1.5", "1.5", "7113"];
    const cells = [...example, ...attributes.map(() => "")];
    const csv = [headers, cells].map((row) => row.map((value) => `"${String(value).replaceAll("\"", "\"\"")}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${kind}-import-template.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleFile(file?: File) {
    setFilename(file?.name ?? "");
    setRecords([]);
    setErrors([]);
    if (!file) return;
    setReading(true);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.replace(/^\uFEFF/, "").trim().toLowerCase(),
      complete: (result) => {
        const nextErrors = result.errors.map((issue) => `CSV row ${issue.row === undefined ? "?" : issue.row + 2}: ${issue.message}`);
        if (result.data.length > 500) nextErrors.push("Import a maximum of 500 rows at a time.");
        const converted: Record<string, unknown>[] = [];
        result.data.slice(0, 500).forEach((row, index) => {
          try {
            const customValues: Record<string, unknown> = {};
            for (const attribute of attributes) {
              const raw = String(row[attribute.fieldKey] ?? "").trim();
              if (attribute.dataType === "number") {
                if (raw && !Number.isFinite(Number(raw))) throw new Error(`${attribute.label} must be a number.`);
                customValues[attribute.fieldKey] = raw ? Number(raw) : "";
              } else if (attribute.dataType === "boolean") {
                if (raw && !["true", "false", "yes", "no", "1", "0"].includes(raw.toLowerCase())) {
                  throw new Error(`${attribute.label} must be true/false, yes/no, or 1/0.`);
                }
                customValues[attribute.fieldKey] = ["true", "yes", "1"].includes(raw.toLowerCase());
              } else {
                customValues[attribute.fieldKey] = raw;
              }
            }
            if (kind === "customer") {
              const name = String(row.name ?? "").trim();
              if (!name) throw new Error("Customer name is required.");
              const pinCode = String(row.pincode ?? "").trim();
              if (pinCode && !/^[0-9]{6}$/.test(pinCode)) throw new Error("PIN code must contain exactly 6 digits.");
              converted.push({
                name,
                address: row.address || "",
                pinCode,
                phone: row.phone || "",
                email: row.email || "",
                pan: row.pan || "",
                gstin: row.gstin || "",
                dob: row.dob || "",
                customValues,
              });
            } else {
              const metal = String(row.metal ?? "").trim().toLowerCase();
              if (!["gold", "silver"].includes(metal)) throw new Error("Metal must be Gold or Silver.");
              const gramsRaw = String(row.weightgrams ?? "").trim();
              const milligramsRaw = String(row.weightmilligrams ?? "").trim();
              const grams = gramsRaw ? Number(gramsRaw) : 0;
              const milligrams = milligramsRaw ? Number(milligramsRaw) : 0;
              if (!Number.isInteger(grams) || grams < 0) throw new Error("Weight grams must be a non-negative whole number.");
              if (!Number.isInteger(milligrams) || milligrams < 0 || milligrams > 999) throw new Error("Weight milligrams must be from 0 to 999.");
              const name = String(row.name ?? "").trim();
              if (!name) throw new Error("Product name is required.");
              const numeric = (key: string, fallback: number) => {
                const raw = String(row[key] ?? "").trim();
                if (!raw) return fallback;
                const value = Number(raw);
                if (!Number.isFinite(value) || value < 0) throw new Error(`${key} must be a non-negative number.`);
                return value;
              };
              converted.push({
                metal: metal === "gold" ? "Gold" : "Silver",
                name,
                purity: row.purity || (metal === "gold" ? "22K" : "925"),
                weight: (grams * 1000 + milligrams) / 1000,
                description: row.description || "",
                makingPct: numeric("makingpct", 10),
                otherPct: numeric("otherpct", 1),
                cgst: numeric("cgst", 1.5),
                sgst: numeric("sgst", 1.5),
                hsn: row.hsn || "7113",
                customValues,
              });
            }
          } catch (reason) {
            nextErrors.push(`Row ${index + 2}: ${reason instanceof Error ? reason.message : "Invalid row."}`);
          }
        });
        setRecords(converted);
        setErrors(nextErrors.slice(0, 8));
        setReading(false);
      },
      error: (issue) => {
        setErrors([issue.message]);
        setReading(false);
      },
    });
  }

  return <section className="content-card bulk-import-panel">
    <div className="bulk-import-heading">
      <div><div className="card-title"><FileUp size={18} /><h2>Bulk import {kind === "customer" ? "customers" : "products"}</h2></div><p>Import into {shopName}. Review the rows, then save them together. Failed imports do not save partial rows.</p></div>
      <div className="heading-actions"><button className="button button-secondary" onClick={downloadTemplate}><Download size={14} /> CSV template</button><button className="icon-button" onClick={onCancel} aria-label="Close bulk import">×</button></div>
    </div>
    <label className="file-picker">Choose CSV file<input type="file" accept=".csv,text/csv" onChange={(event) => handleFile(event.target.files?.[0])} /></label>
    <p className="bulk-help">Use the template's column names. Custom-attribute columns use their field keys. Product weights use whole grams plus 0–999 milligrams.</p>
    {filename && <p className="bulk-file-name">{filename} · {reading ? "Reading…" : `${records.length} valid row${records.length === 1 ? "" : "s"}`}</p>}
    {errors.length > 0 && <div className="alert error"><ul>{errors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></div>}
    {records.length > 0 && <div className="bulk-preview"><strong>Preview</strong><span>{records.slice(0, 3).map((record) => String(record.name ?? "")).join(" · ")}{records.length > 3 ? ` · +${records.length - 3} more` : ""}</span></div>}
    <div className="modal-actions"><button className="button button-secondary" onClick={onCancel}>Cancel</button><button className="button button-primary" disabled={busy || reading || records.length === 0 || errors.length > 0} onClick={() => void onImport(records)}>{busy ? "Importing…" : `Import ${records.length || ""} ${kind === "customer" ? "customers" : "products"}`}</button></div>
  </section>;
}

function CustomerDetailsModal({
  customer,
  transactions,
  loading,
  error,
  onClose,
}: {
  customer: Customer;
  transactions: Invoice[];
  loading: boolean;
  error: string;
  onClose: () => void;
}) {
  const purchases = transactions.reduce((sum, invoice) => sum + invoice.total, 0);
  const paid = transactions.reduce((sum, invoice) => sum + invoice.total - invoiceBalance(invoice), 0);
  const balance = transactions.reduce((sum, invoice) => sum + invoiceBalance(invoice), 0);
  return <Modal title={`Customer · ${customer.name}`} onClose={onClose} wide>
    <div className="customer-details">
      <section className="customer-profile-grid">
        <div><small>PHONE</small><strong>{customer.phone || "—"}</strong></div>
        <div><small>EMAIL</small><strong>{customer.email || "—"}</strong></div>
        <div><small>ADDRESS</small><strong>{customer.address || "—"}</strong></div>
        <div><small>PIN CODE</small><strong>{customer.pinCode || "—"}</strong></div>
        <div><small>PAN / GSTIN</small><strong>{customer.pan || "—"} / {customer.gstin || "—"}</strong></div>
        <div><small>DATE OF BIRTH</small><strong>{customer.dob ? dateLabel(customer.dob) : "—"}</strong></div>
        {Object.entries(customer.customValues).map(([key, value]) => <div key={key}><small>{key.replaceAll("_", " ").toUpperCase()}</small><strong>{String(value ?? "—")}</strong></div>)}
      </section>
      {!loading && !error && <section className="customer-transaction-summary">
        <div><span>Purchases</span><strong>{transactions.length}</strong></div>
        <div><span>Total invoiced</span><strong>{currency(purchases)}</strong></div>
        <div><span>Paid</span><strong>{currency(paid)}</strong></div>
        <div><span>Outstanding</span><strong>{currency(balance)}</strong></div>
      </section>}
      <div className="customer-transactions-heading"><h3>Purchase & payment history</h3><span>Invoices belonging to this customer and shop</span></div>
      {loading && <p className="muted-note">Loading transaction history…</p>}
      {error && <div className="alert error">{error}</div>}
      {!loading && !error && transactions.length === 0 && <div className="empty-state">No purchases or transactions found.</div>}
      {!loading && transactions.map((invoice) => <article className="customer-transaction" key={invoice.id}>
        <header><div><strong>{invoice.number}</strong><span>{dateLabel(invoice.date)} · {invoice.lines.length} item{invoice.lines.length === 1 ? "" : "s"}</span></div><div><strong>{currency(invoice.total)}</strong><span>{invoiceBalance(invoice) === 0 ? "Paid" : `Balance ${currency(invoiceBalance(invoice))}`}</span></div></header>
        <ul>{invoice.lines.map((line) => <li key={line.id}>{line.name} · {line.metal} {line.purity} · {line.weight.toFixed(3)} g</li>)}</ul>
        <div className="customer-payment-history">{invoice.payments.length === 0 ? <span>No payments recorded</span> : invoice.payments.map((payment) => <span key={payment.id}>{dateLabel(payment.date)} · {payment.method} · {currency(payment.amount)}</span>)}</div>
        {invoice.followUps.length > 0 && <div className="customer-followups">{invoice.followUps.map((followUp) => <span key={followUp.id}>{dateLabel(followUp.date)} · {followUp.status} · {followUp.note}</span>)}</div>}
      </article>)}
    </div>
  </Modal>;
}

function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="search-box"><Search size={15} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} /></label>;
}

function RateSummary({ metal, rate }: { metal: Metal; rate?: Rate }) {
  const timestamp = rate?.effectiveAt ? new Date(`${rate.effectiveAt.replace(" ", "T").replace(/Z$/, "")}Z`) : null;
  const timestampLabel = timestamp && !Number.isNaN(timestamp.getTime())
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(timestamp)
    : "";
  return <div className="rate-summary"><span>{metal}</span><strong>{rate ? currency(rate.amount) : "Not set"}<small> / g</small></strong><small>{rate ? `${rate.type === "live" ? "Live" : "Manual"} · ${rate.source}` : "Add a rate"}</small>{timestampLabel && <small>{timestampLabel}</small>}</div>;
}

function RateEditor({ metal, rate, onSave }: { metal: Metal; rate?: Rate; onSave: (event: FormEvent<HTMLFormElement>) => void }) {
  return <form className="rate-editor" onSubmit={onSave}><div><span className={`metal-dot ${metal.toLowerCase()}`} /> <strong>{metal}</strong><small>{rate ? `${rate.type} · ${rate.source}` : "No saved rate"}</small></div><input name="amount" type="number" min="0.01" step="0.01" required defaultValue={rate?.amount ?? ""} placeholder="INR per gram" aria-label={`${metal} rate per gram`} /><button className="button button-secondary">Save rate</button></form>;
}

function InvoiceTable({ invoices, onHistory, onPrint }: { invoices: Invoice[]; onHistory: (invoice: Invoice) => void; onPrint: (invoice: Invoice) => void }) {
  return <div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>CUSTOMER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th /></tr></thead><tbody>{invoices.map((invoice) => { const balance = invoiceBalance(invoice); const status = balance === 0 ? "Paid" : balance < invoice.total ? "Partially paid" : "Pending"; return <tr key={invoice.id}><td><strong>{invoice.number}</strong><small>{invoice.lines.length} item{invoice.lines.length === 1 ? "" : "s"}</small></td><td>{invoice.customerName}<small>{invoice.customerPhone}</small></td><td>{dateLabel(invoice.date)}</td><td><strong>{currency(invoice.total)}</strong></td><td><span className={`status ${status === "Paid" ? "enabled" : "pending"}`}>{status}</span><small>Balance {currency(balance)}</small></td><td className="row-actions"><button className="button button-table" onClick={() => onHistory(invoice)}>History</button><button className="icon-button" title="Print invoice" onClick={() => onPrint(invoice)}><Printer size={16} /></button></td></tr>; })}</tbody></table>{invoices.length === 0 && <div className="empty-state">No invoices yet.</div>}</div>;
}

function Field({ name, label, type = "text", required, defaultValue, wide, min, max, step, minLength, maxLength, autoComplete, pattern, inputMode }: {
  name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number | ""; wide?: boolean;
  min?: string | number; max?: string | number; step?: string; minLength?: number; maxLength?: number; autoComplete?: string;
  pattern?: string; inputMode?: "numeric" | "text";
}) {
  return <label className={`field-label ${wide ? "field-full" : ""}`}>{label}<input name={name} type={type} required={required} defaultValue={defaultValue ?? ""} min={min} max={max} step={step} minLength={minLength} maxLength={maxLength} autoComplete={autoComplete} pattern={pattern} inputMode={inputMode} /></label>;
}

function TextControl({ label, value, onChange, required, wide }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; wide?: boolean }) {
  return <label className={`field-label ${wide ? "field-full" : ""}`}>{label}<input value={value} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}

function NumberControl({ label, value, onChange, step = "0.01" }: { label: string; value: number; onChange: (value: number) => void; step?: string }) {
  return <label className="field-label">{label}<input type="number" min="0" step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function WeightFields({ name, value, onChange }: { name: string; value: number; onChange?: (value: number) => void }) {
  const [weight, setWeight] = useState(value);
  useEffect(() => setWeight(value), [value]);
  const milligrams = Math.round(weight * 1000);
  const gramsValue = Math.floor(milligrams / 1000);
  const milligramsValue = milligrams % 1000;
  const update = (grams: number, mg: number) => {
    const next = (Math.max(0, Math.trunc(grams)) * 1000 + Math.max(0, Math.min(999, Math.trunc(mg)))) / 1000;
    setWeight(next);
    onChange?.(next);
  };
  return <div className="weight-fields field-full"><span className="weight-fields-label">Weight</span><input type="hidden" name={name} value={weight.toFixed(3)} /><label className="field-label">Grams<input type="number" min="0" step="1" value={gramsValue || ""} onChange={(event) => update(Number(event.target.value) || 0, milligramsValue)} /></label><label className="field-label">Milligrams<input type="number" min="0" max="999" step="1" value={milligramsValue || ""} onChange={(event) => update(gramsValue, Number(event.target.value) || 0)} /></label><small>Combined and stored in grams for pricing.</small></div>;
}

function CheckGroup({ name, label, options, selected }: { name: string; label: string; options: string[]; selected: string[] }) {
  return <fieldset className="check-group"><legend>{label}</legend><div>{options.map((option) => <label className="checkbox-label" key={option}><input type="checkbox" name={name} value={option} defaultChecked={selected.includes(option)} />{option}</label>)}</div></fieldset>;
}

function CustomInputs({ attributes, values = {} }: { attributes: CustomAttribute[]; values?: Record<string, unknown> }) {
  if (!attributes.length) return null;
  return <FormSection title="Custom attributes" description="Values are stored in the entity's MySQL table.">{attributes.map((attribute) => {
    const value = values[attribute.fieldKey];
    if (attribute.dataType === "boolean") return <label className="checkbox-label" key={attribute.id}><input type="checkbox" name={`custom_${attribute.fieldKey}`} defaultChecked={Boolean(value)} />{attribute.label}{attribute.required ? " *" : ""}</label>;
    return <Field key={attribute.id} name={`custom_${attribute.fieldKey}`} label={attribute.label} type={attribute.dataType === "number" ? "number" : attribute.dataType} required={attribute.required} defaultValue={value === null || value === undefined ? "" : String(value)} />;
  })}</FormSection>;
}

function FormSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="form-section"><div className="form-section-heading"><div><strong>{title}</strong><span>{description}</span></div></div>{children}</section>;
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={`modal-card ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><h2>{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label="Close">×</button></header><div className="modal-body">{children}</div></section></div>;
}

function EntityModal({ title, onClose, onSubmit, children, busy }: { title: string; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; children: ReactNode; busy: boolean }) {
  return <Modal title={title} onClose={onClose}><form className="stack-form" onSubmit={onSubmit}>{children}<ModalActions busy={busy} onCancel={onClose} label={title.startsWith("Edit") ? "Save changes" : "Save record"} /></form></Modal>;
}

function ModalActions({ busy, onCancel, label }: { busy: boolean; onCancel: () => void; label: string }) {
  return <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onCancel}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Saving…" : label}</button></div>;
}

function SettingsPanel({
  shop,
  isSuperadmin,
  busy,
  onEdit,
  onAddAttribute,
  onDeleteAttribute,
  onUploadLogo,
  onDeleteLogo,
  attributes,
}: {
  shop: Shop;
  isSuperadmin: boolean;
  busy: boolean;
  onEdit: () => void;
  onAddAttribute: () => void;
  onDeleteAttribute: (attribute: CustomAttribute) => void;
  onUploadLogo: (file: File) => void;
  onDeleteLogo: () => void;
  attributes: CustomAttribute[];
}) {
  const logoInput = useRef<HTMLInputElement>(null);
  return <section className="settings-grid">
    <article className="content-card settings-card">
      <div className="card-title"><Store size={18} /><h2>Business details</h2></div>
      <dl><dt>Owner</dt><dd>{shop.owner || "—"}</dd><dt>Address</dt><dd>{shop.address}</dd><dt>Location</dt><dd>{shop.city}, {shop.state}, {shop.country}</dd><dt>Phone / email</dt><dd>{shop.phone} · {shop.email}</dd><dt>GSTIN / PAN</dt><dd>{shop.gstin || "—"} · {shop.pan || "—"}</dd></dl>
      {isSuperadmin && <button className="button button-secondary" onClick={onEdit}>Edit shop details</button>}
    </article>
    <article className="content-card settings-card">
      <div className="card-title"><Users size={18} /><h2>Shop administrator</h2></div>
      <dl><dt>Name</dt><dd>{shop.adminName}</dd><dt>Username</dt><dd>{shop.adminUsername}</dd><dt>Contact</dt><dd>{shop.adminPhone} · {shop.adminEmail}</dd></dl>
    </article>
    <article className="content-card settings-card">
      <div className="card-title"><Store size={18} /><h2>Shop logo</h2></div>
      <p className="muted-note">Upload a PNG, JPEG, or WebP logo (up to 2 MB). It appears in the shop portal and printed invoices.</p>
      {shop.logoUrl && <img className="shop-logo-preview" src={shop.logoUrl} alt={`${shop.name} logo preview`} />}
      <input
        ref={logoInput}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onUploadLogo(file);
        }}
      />
      <div className="settings-actions">
        <button className="button button-secondary" disabled={busy} onClick={() => logoInput.current?.click()}>{shop.logoUrl ? "Replace logo" : "Upload logo"}</button>
        {shop.logoUrl && <button className="button button-secondary" disabled={busy} onClick={onDeleteLogo}>Remove logo</button>}
      </div>
    </article>
    {isSuperadmin && <article className="content-card settings-card">
      <div className="card-title"><Settings size={18} /><h2>Custom attributes</h2></div>
      <p className="muted-note">Define typed fields for a shop entity. Adding one updates its MySQL table schema. Deleting one drops its column and permanently removes its saved values.</p>
      <div className="attribute-list">
        {attributes.map((item) => <div className="attribute-list-item" key={item.id}>
          <span>{item.entity}: {item.label} <small>({item.dataType})</small></span>
          <button className="button button-table" disabled={busy} onClick={() => onDeleteAttribute(item)}>Delete</button>
        </div>)}
        {attributes.length === 0 && <span>No custom attributes configured.</span>}
      </div>
      <button className="button button-primary" disabled={busy} onClick={onAddAttribute}><Plus size={15} /> Add attribute</button>
    </article>}
  </section>;
}

function PrintInvoice({ invoice, shopLogoUrl, onClose }: { invoice: Invoice; shopLogoUrl?: string; onClose: () => void }) {
  const paid = invoice.total - invoiceBalance(invoice);
  return <div className="print-overlay">
    <div className="print-toolbar"><button className="button button-secondary" onClick={onClose}>Close preview</button><button className="button button-primary" onClick={() => window.print()}><Printer size={15} /> Print invoice</button></div>
    <article className="invoice-print">
      <header>
        <div className="invoice-shop-heading">
          {shopLogoUrl && <img className="invoice-shop-logo" src={shopLogoUrl} alt={`${invoice.shopName} logo`} />}
          <div><h1>{invoice.shopName}</h1><p>{invoice.shopAddress}</p><p>{invoice.shopPhone} · {invoice.shopEmail}</p><p>GSTIN: {invoice.shopGstin || "—"} · PAN: {invoice.shopPan || "—"}</p></div>
        </div>
        <div className="invoice-print-title"><h2>TAX INVOICE</h2><strong>{invoice.number}</strong><span>{dateLabel(invoice.date)}</span></div>
      </header>
      <hr />
      <section className="invoice-party"><div><small>BILL TO</small><strong>{invoice.customerName}</strong><span>{invoice.customerAddress}</span><span>{invoice.customerPhone}</span><span>PAN: {invoice.customerPan || "—"} · GSTIN: {invoice.customerGstin || "—"}</span></div><div><small>SHOP</small><strong>{invoice.shopOwner}</strong></div></section>
      <table><thead><tr><th>ITEM / HSN / PURITY / WEIGHT / RATE</th><th>METAL VALUE</th><th>MAKING</th><th>OTHER</th><th>CGST</th><th>SGST</th><th>LINE TOTAL</th></tr></thead><tbody>{invoice.lines.map((line) => { const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100; const metalValue = round(line.weight * line.rate); const making = round(metalValue * line.makingPct / 100); const other = round(metalValue * line.otherPct / 100); const taxable = metalValue + making + other; const cgst = round(taxable * line.cgst / 100); const sgst = round(taxable * line.sgst / 100); return <tr key={line.id}><td><strong>{line.name}</strong><small>{line.description}</small><small>HSN {line.hsn} · {line.metal} {line.purity} · {line.weight.toFixed(3)} g · {currency(line.rate)}/g</small></td><td>{currency(metalValue)}</td><td>{currency(making)}<small>{line.makingPct}%</small></td><td>{currency(other)}<small>{line.otherPct}%</small></td><td>{currency(cgst)}<small>{line.cgst}%</small></td><td>{currency(sgst)}<small>{line.sgst}%</small></td><td>{currency(metalValue + making + other + cgst + sgst)}</td></tr>; })}</tbody></table>
      <section className="invoice-summary"><div><span>CGST</span><strong>{currency(invoice.cgstTotal)}</strong></div><div><span>SGST</span><strong>{currency(invoice.sgstTotal)}</strong></div><div className="invoice-grand"><span>Grand total</span><strong>{currency(invoice.total)}</strong></div><div><span>Amount paid</span><strong>{currency(paid)}</strong></div><div><span>Balance due</span><strong>{currency(invoiceBalance(invoice))}</strong></div></section>
      <p className="invoice-words"><strong>Amount in words:</strong> {amountWords(invoice.total)}</p>
      <footer>Thank you for your business.</footer>
    </article>
  </div>;
}

export default App;
