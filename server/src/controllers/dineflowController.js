import crypto from 'crypto';
import QRCode from 'qrcode';
import * as repo from '../data/repository.js';
import { signToken, verifyToken } from '../middleware/auth.js';
import {
  sanitizeOrderForKitchen,
  emitTableUpdated,
  emitMenuUpdated,
  emitOrderCreated,
  emitOrderStatusChanged,
  emitPaymentRecorded,
  getPresence,
} from '../socket/io.js';

const CUSTOMER_COOKIE_NAME = 'df_cust_sessions';

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getSafeBaseUrl(req) {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return /^https?:\/\/[a-zA-Z0-9.:-]+$/.test(`${proto}://${host}`)
    ? `${proto}://${host}`
    : 'http://localhost:3000';
}

function parseCookies(cookieHeader = '') {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function readCustomerSessionMap(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  const raw = cookies[CUSTOMER_COOKIE_NAME];
  if (!raw) return {};
  const claims = verifyToken(raw);
  if (!claims || !claims.sessions || typeof claims.sessions !== 'object') return {};
  return { ...claims.sessions };
}

function writeCustomerSessionCookie(req, res, sessionMap) {
  // Keep only last 10 tables in cookie to stay tiny
  const entries = Object.entries(sessionMap).slice(-10);
  const compact = Object.fromEntries(entries);
  const signed = signToken({ role: 'customer', sessions: compact });
  const isHttps =
    (req.get('x-forwarded-proto') || req.protocol || '').toLowerCase().includes('https') ||
    process.env.NODE_ENV === 'production';
  const attrs = [
    `${CUSTOMER_COOKIE_NAME}=${encodeURIComponent(signed)}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${24 * 60 * 60}`,
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

async function buildTableQRPayload(req, table) {
  const safeBase = getSafeBaseUrl(req);
  const qrPath = table.qrSecret
    ? `/?role=customer&table=${table.tableNumber}&t=${encodeURIComponent(table.qrSecret)}`
    : `/?role=customer&table=${table.tableNumber}`;
  const qrUrl = `${safeBase}${qrPath}`;
  const dataUrl = await QRCode.toDataURL(qrUrl, {
    width: 320,
    margin: 2,
    color: { dark: '#18181B', light: '#FFFFFF' },
  });
  return {
    _id: table._id,
    tableNumber: table.tableNumber,
    label: table.label,
    section: table.section,
    capacity: table.capacity,
    status: table.status,
    qrPath,
    qrUrl,
    qrCode: `DINEFLOW:${table.tableNumber}`,
    dataUrl,
  };
}

// ---------- Auth (Customer Session + Mandatory Staff Login) ----------
export const getAuthStatus = asyncHandler(async (_req, res) => {
  const status = await repo.getAuthStatus();
  res.json(status);
});

export const bootstrapStaff = asyncHandler(async (req, res) => {
  const account = await repo.bootstrapStaffAccount(req.validated);
  const token = signToken({ role: account.role, username: account.username });
  res.status(201).json({
    message: `${account.role === 'admin' ? 'Admin' : 'Kitchen'} passcode configured.`,
    token,
    user: { role: account.role, username: account.username },
  });
});

export const loginStaff = asyncHandler(async (req, res) => {
  const account = await repo.verifyStaffLogin(req.validated);
  const token = signToken({ role: account.role, username: account.username });
  res.json({
    message: `Signed in to ${account.role === 'admin' ? 'Admin' : 'Kitchen'} Dashboard.`,
    token,
    user: { role: account.role, username: account.username },
  });
});

export const getCurrentAuth = asyncHandler(async (req, res) => {
  res.json({ user: req.auth });
});

export const logoutStaff = asyncHandler(async (_req, res) => {
  res.json({ message: 'Signed out.' });
});

export const createCustomerSession = asyncHandler(async (req, res) => {
  const { tableNumber, tableToken, resumeSessionToken } = req.validated;

  // Backend validates table exists and verifies QR secret token if present
  const tableRecord = await repo.validateTableQrIdentity(tableNumber, tableToken);
  const tableSummary = {
    tableNumber: tableRecord.tableNumber,
    label: tableRecord.label,
    capacity: tableRecord.capacity,
    section: tableRecord.section,
  };

  // Resume existing session strictly scoped to THIS EXACT tableNumber (never cross-table!)
  const sessionMap = readCustomerSessionMap(req);
  const tableKey = String(tableRecord.tableNumber);
  let sessionId = typeof sessionMap[tableKey] === 'string' ? sessionMap[tableKey] : '';

  if (!sessionId && resumeSessionToken) {
    const resumeClaims = verifyToken(resumeSessionToken);
    if (
      resumeClaims &&
      resumeClaims.role === 'customer' &&
      Number(resumeClaims.tableNumber) === tableRecord.tableNumber &&
      typeof resumeClaims.sessionId === 'string' &&
      resumeClaims.sessionId
    ) {
      sessionId = resumeClaims.sessionId;
    }
  }

  if (!sessionId) {
    sessionId = `sess_${crypto.randomBytes(12).toString('hex')}`;
  }

  sessionMap[tableKey] = sessionId;
  writeCustomerSessionCookie(req, res, sessionMap);

  const token = signToken({
    role: 'customer',
    tableNumber: tableRecord.tableNumber,
    sessionId,
  });

  // Always return latest orders from the database immediately so returning customers never see reset statuses
  const [orders, settings] = await Promise.all([
    repo.getCustomerOrdersBySession(sessionId, tableRecord.tableNumber),
    repo.getSettings(),
  ]);

  res.status(200).json({
    token,
    sessionId,
    table: tableSummary,
    orders,
    preferences: {
      restaurantName: settings.restaurantName,
      allowPrepay: settings.allowPrepay,
      allowPostpay: settings.allowPostpay,
      taxRate: settings.taxRate,
    },
  });
});

// ---------- Shared Public Menu ----------
export const getMenuCategories = asyncHandler(async (_req, res) => {
  const categories = await repo.getMenuCategories();
  res.json(categories);
});

export const getMenuItems = asyncHandler(async (req, res) => {
  const items = await repo.getMenuItems({
    category: req.query.category,
    type: req.query.type,
    search: req.query.search,
    availableOnly: req.query.availableOnly,
  });
  res.json(items);
});

// ---------- Customer (Strictly Table & Session-Scoped) ----------
function enforceTableScope(req, res) {
  const requested = req.query.tableNumber ?? req.headers['x-table-number'];
  if (requested !== undefined && requested !== '') {
    if (Number(requested) !== Number(req.auth.tableNumber)) {
      res.status(403).json({ error: 'Access denied: cannot access another table’s orders.' });
      return false;
    }
  }
  return true;
}

export const getCustomerContext = asyncHandler(async (req, res) => {
  if (!enforceTableScope(req, res)) return;
  const table = await repo.getPublicTableSummary(req.auth.tableNumber);
  const orders = await repo.getCustomerOrdersBySession(req.auth.sessionId, req.auth.tableNumber);
  const settings = await repo.getSettings();
  res.json({
    table,
    orders,
    preferences: {
      restaurantName: settings.restaurantName,
      allowPrepay: settings.allowPrepay,
      allowPostpay: settings.allowPostpay,
      taxRate: settings.taxRate,
    },
  });
});

export const getCustomerOrders = asyncHandler(async (req, res) => {
  if (!enforceTableScope(req, res)) return;
  const orders = await repo.getCustomerOrdersBySession(req.auth.sessionId, req.auth.tableNumber);
  res.json(orders);
});

export const createCustomerOrder = asyncHandler(async (req, res) => {
  if (!enforceTableScope(req, res)) return;
  const { order, rawOrder, table, duplicate } = await repo.createCustomerOrder({
    ...req.validated,
    tableNumber: req.auth.tableNumber,
    customerSessionId: req.auth.sessionId,
  });
  if (!duplicate) {
    emitOrderCreated(rawOrder);
    if (table) emitTableUpdated(table);
  }
  res.status(duplicate ? 200 : 201).json({
    message: duplicate
      ? `Order ${order.orderNumber} was already received.`
      : `Order ${order.orderNumber} sent to the Kitchen.`,
    order,
    duplicate,
  });
});

export const getCustomerBill = asyncHandler(async (req, res) => {
  if (!enforceTableScope(req, res)) return;
  const bill = await repo.generateBill(req.params.orderId, {
    requireSessionId: req.auth.sessionId,
  });
  res.json(bill);
});

export const createCustomerPaymentIntent = asyncHandler(async (req, res) => {
  const result = await repo.createPaymentIntent({
    orderId: req.validated.orderId,
    method: req.validated.method,
    paymentTiming: req.validated.paymentTiming,
    customerSessionId: req.auth.sessionId,
  });
  res.status(201).json(result);
});

export const confirmCustomerPaymentIntent = asyncHandler(async (req, res) => {
  const result = await repo.confirmPaymentIntent({
    intentId: req.validated.intentId,
    confirmationToken: req.validated.confirmationToken,
    referenceNote: req.validated.referenceNote,
    clientRequestId: req.validated.clientRequestId,
    customerSessionId: req.auth.sessionId,
  });

  if (!result.duplicate && result.payment && result.order) {
    emitPaymentRecorded(result.payment, result.order);
    try {
      const updatedTable = await repo.getTableByNumber(result.order.tableNumber);
      emitTableUpdated(updatedTable);
    } catch {
      // Non-fatal
    }
  }

  res.status(result.duplicate ? 200 : 201).json({
    message: result.duplicate
      ? `Payment for ${result.payment.orderNumber} was already confirmed.`
      : `Payment of ₹${result.payment.amount.toFixed(2)} confirmed via ${result.payment.method}.`,
    payment: result.payment,
    order: result.order,
    duplicate: result.duplicate,
  });
});

// ---------- Kitchen (Prep-Only Data — Zero PII / Zero Payments) ----------
export const getKitchenOrders = asyncHandler(async (_req, res) => {
  const queue = await repo.getKitchenOrders();
  res.json(queue);
});

export const updateKitchenOrderStatus = asyncHandler(async (req, res) => {
  const { order: updated, previousStatus } = await repo.updateOrderStatus({
    orderId: req.params.id,
    status: req.validated.status,
    actor: 'kitchen',
    note:
      req.validated.status === 'Preparing'
        ? 'Kitchen started preparing order'
        : 'Order ready at kitchen pass',
  });

  if (previousStatus !== updated.status) {
    emitOrderStatusChanged(updated, { actor: 'kitchen', previousStatus });
  }

  res.json({
    message: `Order ${updated.orderNumber} marked as ${updated.status}.`,
    order: sanitizeOrderForKitchen(updated),
  });
});

export const updateKitchenItemStatus = asyncHandler(async (req, res) => {
  const result = await repo.updateOrderItemStatus({
    orderId: req.params.id,
    itemId: req.params.itemId,
    status: req.validated.status,
    actor: 'kitchen',
  });

  emitOrderStatusChanged(result.order, {
    actor: 'kitchen',
    previousStatus: result.previousStatus,
    itemId: result.itemId,
    itemName: result.itemName,
    itemStatus: result.itemStatus,
  });

  res.json({
    message: `${result.itemName} marked ${result.itemStatus}.`,
    order: sanitizeOrderForKitchen(result.order),
    itemId: result.itemId,
    itemStatus: result.itemStatus,
  });
});

// ---------- Admin (Full Access) ----------
export const getAdminOverview = asyncHandler(async (_req, res) => {
  const overview = await repo.getAdminOverview();
  res.json({ ...overview, presence: getPresence() });
});

export const updateAdminOrderStatus = asyncHandler(async (req, res) => {
  const { order: updated, previousStatus } = await repo.updateOrderStatus({
    orderId: req.params.id,
    status: req.validated.status,
    actor: 'admin',
    note: req.validated.note || `Marked as ${req.validated.status} by Admin`,
  });

  if (previousStatus !== updated.status) {
    emitOrderStatusChanged(updated, { actor: 'admin', previousStatus });
    try {
      const updatedTable = await repo.getTableByNumber(updated.tableNumber);
      emitTableUpdated(updatedTable);
    } catch {
      // Non-fatal
    }
  }

  res.json({
    message: `Order ${updated.orderNumber} updated to ${updated.status}.`,
    order: updated,
  });
});

export const updateAdminItemStatus = asyncHandler(async (req, res) => {
  const result = await repo.updateOrderItemStatus({
    orderId: req.params.id,
    itemId: req.params.itemId,
    status: req.validated.status,
    actor: 'admin',
  });

  emitOrderStatusChanged(result.order, {
    actor: 'admin',
    previousStatus: result.previousStatus,
    itemId: result.itemId,
    itemName: result.itemName,
    itemStatus: result.itemStatus,
  });
  try {
    const updatedTable = await repo.getTableByNumber(result.order.tableNumber);
    emitTableUpdated(updatedTable);
  } catch {
    // Non-fatal
  }

  res.json({
    message: `${result.itemName} marked ${result.itemStatus}.`,
    order: result.order,
    itemId: result.itemId,
    itemStatus: result.itemStatus,
  });
});

export const getAdminBill = asyncHandler(async (req, res) => {
  const bill = await repo.generateBill(req.params.orderId);
  res.json(bill);
});

export const recordAdminPayment = asyncHandler(async (req, res) => {
  const result = await repo.recordPayment({
    ...req.validated,
    paidBy: 'admin',
  });
  if (!result.duplicate) {
    emitPaymentRecorded(result.payment, result.order);
    try {
      const updatedTable = await repo.getTableByNumber(result.order.tableNumber);
      emitTableUpdated(updatedTable);
    } catch {
      // Non-fatal
    }
  }
  res.status(result.duplicate ? 200 : 201).json({
    message: result.duplicate
      ? `Payment for ${result.payment.orderNumber} was already recorded.`
      : `Payment of ₹${result.payment.amount.toFixed(2)} recorded via ${result.payment.method}.`,
    ...result,
  });
});

export const createAdminTable = asyncHandler(async (req, res) => {
  const table = await repo.createTable(req.validated);
  const qr = await buildTableQRPayload(req, table);
  emitTableUpdated(table, 'created');
  res.status(201).json({
    message: `${table.label} added with unique QR code.`,
    table,
    qr,
  });
});

export const deleteAdminTable = asyncHandler(async (req, res) => {
  const table = await repo.deleteTable(req.params.id);
  emitTableUpdated(table, 'deleted');
  res.json({ message: `${table.label} removed.`, table });
});

export const getAllAdminTableQRCodes = asyncHandler(async (req, res) => {
  const tables = await repo.getAllTables();
  const qrCodes = await Promise.all(tables.map((t) => buildTableQRPayload(req, t)));
  res.json(qrCodes);
});

export const updateAdminTableStatus = asyncHandler(async (req, res) => {
  const table = await repo.updateTableStatus({
    tableId: req.params.id,
    status: req.validated.status,
  });
  emitTableUpdated(table);
  res.json({ message: `${table.label} set to ${table.status}.`, table });
});

export const createAdminMenuItem = asyncHandler(async (req, res) => {
  const item = await repo.createMenuItem(req.validated);
  emitMenuUpdated(item, 'created');
  res.status(201).json({ message: `${item.name} added to menu.`, item });
});

export const updateAdminMenuItem = asyncHandler(async (req, res) => {
  const item = await repo.updateMenuItem(req.params.id, req.validated);
  emitMenuUpdated(item, 'updated');
  res.json({ message: `${item.name} updated.`, item });
});

export const deleteAdminMenuItem = asyncHandler(async (req, res) => {
  const item = await repo.deleteMenuItem(req.params.id);
  emitMenuUpdated(item, 'deleted');
  res.json({ message: `${item.name} removed from menu.`, item });
});

export const getAdminSettings = asyncHandler(async (_req, res) => {
  const settings = await repo.getSettings();
  res.json(settings);
});

export const updateAdminSettings = asyncHandler(async (req, res) => {
  const settings = await repo.updateSettings(req.validated);
  res.json({ message: 'Restaurant settings saved.', settings });
});

export const updateKitchenPasscode = asyncHandler(async (req, res) => {
  await repo.setKitchenPasscode(req.validated.passcode);
  res.json({ message: 'Kitchen passcode updated.' });
});

// ---------- Table QR Code Generator (Admin Only) ----------
export const getTableQRCode = asyncHandler(async (req, res) => {
  const table = await repo.getTableByNumber(req.params.tableNumber);
  const qr = await buildTableQRPayload(req, table);
  res.json(qr);
});

export const getPublicTableList = asyncHandler(async (_req, res) => {
  const tables = await repo.getAllTables();
  res.json(
    tables.map((t) => ({
      tableNumber: t.tableNumber,
      label: t.label,
      section: t.section,
      capacity: t.capacity,
    }))
  );
});
