import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import QRCode from 'qrcode';
import { getDbMode } from '../config/db.js';
import { Table } from '../models/Table.js';
import { MenuItem, MENU_CATEGORIES } from '../models/MenuItem.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { PaymentIntent } from '../models/PaymentIntent.js';
import { StaffAccount } from '../models/StaffAccount.js';
import { RestaurantSettings } from '../models/RestaurantSettings.js';
import { SEED_TABLES, SEED_MENU_ITEMS, TAX_RATE } from './seedData.js';
import {
  hashPassword,
  verifyPassword,
  verifyPlainPasscodeTimingSafe,
  signPaymentConfirmation,
  verifyPaymentConfirmation,
} from '../middleware/auth.js';
import { sanitizeOrderForKitchen, sanitizeOrderForCustomer } from '../socket/io.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FALLBACK_DIR = path.resolve(__dirname, '../../data');
const FALLBACK_FILE = path.join(FALLBACK_DIR, 'store.json');

const DEFAULT_SETTINGS = {
  key: 'default',
  restaurantName: 'DineFlow Kitchen & Dining',
  address: '14 Residency Road, Indiranagar · Bengaluru 560038',
  phone: '+91 80 4128 7700',
  gstin: '29AABCD1234E1Z5',
  upiId: 'dineflow@icici',
  taxRate: TAX_RATE,
  allowPrepay: true,
  allowPostpay: true,
};

const INTENT_TTL_MS = 15 * 60 * 1000;

function genId() {
  return crypto.randomBytes(12).toString('hex');
}

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function computeBillTotals(items, taxRate = TAX_RATE) {
  const safeRate = Number.isFinite(Number(taxRate)) ? Number(taxRate) : TAX_RATE;
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
  const tax = roundMoney(subtotal * safeRate);
  const total = roundMoney(subtotal + tax);
  return { subtotal, taxRate: safeRate, tax, total };
}

function makeOrderNumber(seq) {
  return `ORD-${String(1000 + seq).padStart(4, '0')}`;
}

function makeBillNumber(seq) {
  return `INV-${String(2000 + seq).padStart(4, '0')}`;
}

function makeIntentId() {
  return `pi_${crypto.randomBytes(10).toString('hex')}`;
}

function makeQrSecret() {
  return crypto.randomBytes(12).toString('hex');
}

function defaultItemStatusFromOrder(orderStatus) {
  if (orderStatus === 'Preparing') return 'Preparing';
  if (orderStatus === 'Ready') return 'Ready';
  if (orderStatus === 'Served' || orderStatus === 'Completed') return 'Served';
  return 'New';
}

function deriveOrderStatus(items, currentOrderStatus = 'Pending') {
  if (!Array.isArray(items) || items.length === 0) return currentOrderStatus;
  const statuses = items.map((i) => i.status || defaultItemStatusFromOrder(currentOrderStatus));
  if (statuses.every((s) => s === 'Served')) {
    return currentOrderStatus === 'Completed' ? 'Completed' : 'Served';
  }
  if (statuses.every((s) => s === 'Ready' || s === 'Served')) {
    return 'Ready';
  }
  if (statuses.some((s) => s === 'Preparing' || s === 'Ready' || s === 'Served')) {
    return 'Preparing';
  }
  return 'Pending';
}

function normalizeOrderItemsStatus(order) {
  if (!order || !Array.isArray(order.items)) return order;
  const fallback = defaultItemStatusFromOrder(order.status);
  for (const item of order.items) {
    if (!item.status) {
      item.status = fallback;
    }
    if (!item.statusUpdatedAt) {
      item.statusUpdatedAt = order.updatedAt || order.createdAt || new Date().toISOString();
    }
  }
  return order;
}

// ---------- Local JSON fallback state ----------
let localStore = null;

function buildInitialLocalStore() {
  const now = new Date().toISOString();
  const menuItems = SEED_MENU_ITEMS.map((m) => ({ _id: genId(), ...m, createdAt: now, updatedAt: now }));
  const tables = SEED_TABLES.map((t) => ({
    _id: genId(),
    ...t,
    qrSecret: makeQrSecret(),
    customerDetails: { name: '', guests: 0, assignedAt: null },
    assignedWaiter: null,
    currentOrderId: null,
    createdAt: now,
    updatedAt: now,
  }));

  const findMenu = (code) => menuItems.find((m) => m.itemCode === code);
  const buildLine = (code, qty, note = '') => {
    const m = findMenu(code);
    return {
      _id: genId(),
      menuItem: m._id,
      itemCode: m.itemCode,
      name: m.name,
      category: m.category,
      type: m.type,
      imageUrl: m.imageUrl,
      price: m.price,
      quantity: qty,
      specialInstructions: note,
      itemTotal: roundMoney(m.price * qty),
    };
  };

  const t3 = tables.find((t) => t.tableNumber === 3);
  const t6 = tables.find((t) => t.tableNumber === 6);
  const t8 = tables.find((t) => t.tableNumber === 8);

  const items1 = [
    buildLine('SUP-04', 2, 'Extra crispy noodles on the side'),
    buildLine('IND-01', 1, 'Medium spicy'),
    buildLine('BRD-05', 3, ''),
    buildLine('BEV-02', 2, 'Sweet & salted'),
  ];
  const tot1 = computeBillTotals(items1, TAX_RATE);
  const order1 = {
    _id: genId(),
    orderNumber: 'ORD-1001',
    billNumber: 'INV-2001',
    clientRequestId: 'seed-ord-1001',
    customerSessionId: 'seed-session-3',
    table: t3._id,
    tableNumber: t3.tableNumber,
    customerDetails: { name: 'Kavya Menon', guests: 3 },
    items: items1,
    ...tot1,
    status: 'Preparing',
    paymentStatus: 'Pending',
    paymentTiming: 'after_serving',
    source: 'customer',
    paidAt: null,
    statusHistory: [
      { status: 'Pending', actor: 'customer', note: 'Order placed via Table QR', timestamp: new Date(Date.now() - 18 * 60 * 1000).toISOString() },
      { status: 'Preparing', actor: 'kitchen', note: 'Kitchen started preparing', timestamp: new Date(Date.now() - 10 * 60 * 1000).toISOString() },
    ],
    createdAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  };
  t3.status = 'Occupied';
  t3.customerDetails = { name: 'Kavya Menon', guests: 3, assignedAt: new Date(Date.now() - 25 * 60 * 1000).toISOString() };
  t3.currentOrderId = order1._id;

  const items2 = [
    buildLine('STR-11', 1, 'Extra mint chutney'),
    buildLine('CHN-08', 1, 'Less spicy'),
    buildLine('MOM-06', 1, ''),
    buildLine('DES-02', 2, 'No sugar syrup drizzle'),
  ];
  const tot2 = computeBillTotals(items2, TAX_RATE);
  const order2 = {
    _id: genId(),
    orderNumber: 'ORD-1002',
    billNumber: 'INV-2002',
    clientRequestId: 'seed-ord-1002',
    customerSessionId: 'seed-session-6',
    table: t6._id,
    tableNumber: t6.tableNumber,
    customerDetails: { name: 'Vikram Deshmukh', guests: 4 },
    items: items2,
    ...tot2,
    status: 'Ready',
    paymentStatus: 'Pending',
    paymentTiming: 'after_serving',
    source: 'customer',
    paidAt: null,
    statusHistory: [
      { status: 'Pending', actor: 'customer', note: 'Order placed via Table QR', timestamp: new Date(Date.now() - 32 * 60 * 1000).toISOString() },
      { status: 'Preparing', actor: 'kitchen', note: 'Kitchen started preparing', timestamp: new Date(Date.now() - 22 * 60 * 1000).toISOString() },
      { status: 'Ready', actor: 'kitchen', note: 'Order ready at kitchen pass', timestamp: new Date(Date.now() - 4 * 60 * 1000).toISOString() },
    ],
    createdAt: new Date(Date.now() - 32 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
  };
  t6.status = 'Occupied';
  t6.customerDetails = { name: 'Vikram Deshmukh', guests: 4, assignedAt: new Date(Date.now() - 38 * 60 * 1000).toISOString() };
  t6.currentOrderId = order2._id;

  const items3 = [
    buildLine('BIR-05', 2, 'Extra raita'),
    buildLine('BEV-05', 2, 'Less sugar'),
  ];
  const tot3 = computeBillTotals(items3, TAX_RATE);
  const order3 = {
    _id: genId(),
    orderNumber: 'ORD-1003',
    billNumber: 'INV-2003',
    clientRequestId: 'seed-ord-1003',
    customerSessionId: 'seed-session-8',
    table: t8._id,
    tableNumber: t8.tableNumber,
    customerDetails: { name: 'Ananya Iyer', guests: 2 },
    items: items3,
    ...tot3,
    status: 'Completed',
    paymentStatus: 'Paid',
    paymentTiming: 'after_serving',
    source: 'customer',
    paidAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    statusHistory: [
      { status: 'Pending', actor: 'customer', note: 'Order placed via Table QR', timestamp: new Date(Date.now() - 95 * 60 * 1000).toISOString() },
      { status: 'Preparing', actor: 'kitchen', note: 'Kitchen started preparing', timestamp: new Date(Date.now() - 88 * 60 * 1000).toISOString() },
      { status: 'Ready', actor: 'kitchen', note: 'Order ready at kitchen pass', timestamp: new Date(Date.now() - 72 * 60 * 1000).toISOString() },
      { status: 'Served', actor: 'admin', note: 'Served at table', timestamp: new Date(Date.now() - 68 * 60 * 1000).toISOString() },
      { status: 'Completed', actor: 'admin', note: 'Paid via UPI', timestamp: new Date(Date.now() - 45 * 60 * 1000).toISOString() },
    ],
    createdAt: new Date(Date.now() - 95 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  };
  const payment3 = {
    _id: genId(),
    order: order3._id,
    orderNumber: order3.orderNumber,
    billNumber: order3.billNumber,
    tableNumber: order3.tableNumber,
    customerName: 'Ananya Iyer',
    method: 'UPI',
    amount: order3.total,
    status: 'Paid',
    paidBy: 'customer',
    paymentTiming: 'after_serving',
    referenceNote: 'UPI QR confirmed',
    paidAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    updatedAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  };

  return {
    meta: { orderSeq: 3, billSeq: 3 },
    tables,
    menuItems,
    orders: [order1, order2, order3],
    payments: [payment3],
    paymentIntents: [],
    staffAccounts: [],
    settings: { ...DEFAULT_SETTINGS, updatedAt: now },
  };
}

function loadLocalStore() {
  if (localStore) return localStore;
  try {
    if (fs.existsSync(FALLBACK_FILE)) {
      const raw = fs.readFileSync(FALLBACK_FILE, 'utf-8');
      localStore = JSON.parse(raw);
      return localStore;
    }
  } catch (err) {
    console.warn('[DineFlow DB] Could not read fallback store, re-seeding:', err.message);
  }
  localStore = buildInitialLocalStore();
  saveLocalStore();
  return localStore;
}

function saveLocalStore() {
  try {
    if (!fs.existsSync(FALLBACK_DIR)) {
      fs.mkdirSync(FALLBACK_DIR, { recursive: true });
    }
    fs.writeFileSync(FALLBACK_FILE, JSON.stringify(localStore, null, 2), 'utf-8');
  } catch (err) {
    console.error('[DineFlow DB] Failed to persist local store:', err.message);
  }
}

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(String(id));
}

// ---------- Seeding entry point ----------
export async function initializeDatabaseData() {
  if (getDbMode() === 'mongodb') {
    const menuCount = await MenuItem.countDocuments();
    if (menuCount === 0) {
      await MenuItem.insertMany(SEED_MENU_ITEMS);
    } else {
      const existingItems = await MenuItem.find({}, { itemCode: 1, imageUrl: 1 }).lean();
      const existingCodes = new Set(existingItems.map((m) => m.itemCode));
      const missing = SEED_MENU_ITEMS.filter((item) => !existingCodes.has(item.itemCode));
      if (missing.length > 0) {
        await MenuItem.insertMany(missing);
      }
      const emptyImageCodes = new Set(
        existingItems.filter((m) => !m.imageUrl).map((m) => m.itemCode)
      );
      const imageUpdates = SEED_MENU_ITEMS.filter(
        (item) => emptyImageCodes.has(item.itemCode) && item.imageUrl
      ).map((item) => ({
        updateOne: {
          filter: { itemCode: item.itemCode, $or: [{ imageUrl: '' }, { imageUrl: null }] },
          update: { $set: { imageUrl: item.imageUrl, imageVerified: true } },
        },
      }));
      if (imageUpdates.length > 0) {
        await MenuItem.bulkWrite(imageUpdates);
      }
    }

    const tableCount = await Table.countDocuments();
    if (tableCount === 0) {
      await Table.insertMany(
        SEED_TABLES.map((t) => ({ ...t, qrSecret: makeQrSecret() }))
      );
    } else {
      const tablesMissingQr = await Table.find({
        $or: [{ qrSecret: '' }, { qrSecret: null }, { qrSecret: { $exists: false } }],
      });
      for (const tbl of tablesMissingQr) {
        tbl.qrSecret = makeQrSecret();
        await tbl.save();
      }
    }

    const existingSettings = await RestaurantSettings.findOne({ key: 'default' }).lean();
    if (!existingSettings) {
      await RestaurantSettings.create(DEFAULT_SETTINGS);
    }
    console.log('[DineFlow DB] MongoDB seed verification complete.');
  } else {
    loadLocalStore();
    const seedByCode = new Map(SEED_MENU_ITEMS.map((m) => [m.itemCode, m]));
    let changed = false;

    for (const item of localStore.menuItems) {
      const seed = seedByCode.get(item.itemCode);
      if (seed && seed.imageUrl && !item.imageUrl) {
        item.imageUrl = seed.imageUrl;
        item.imageVerified = true;
        changed = true;
      }
    }
    // Add any missing seed menu items without modifying existing ones
    const existingCodes = new Set(localStore.menuItems.map((m) => m.itemCode));
    for (const seed of SEED_MENU_ITEMS) {
      if (!existingCodes.has(seed.itemCode)) {
        localStore.menuItems.push({
          _id: genId(),
          ...seed,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        changed = true;
      }
    }
    if (!Array.isArray(localStore.staffAccounts)) {
      localStore.staffAccounts = [];
      changed = true;
    }
    if (!Array.isArray(localStore.paymentIntents)) {
      localStore.paymentIntents = [];
      changed = true;
    }
    if (!localStore.settings) {
      localStore.settings = { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() };
      changed = true;
    }
    for (const tbl of localStore.tables || []) {
      if (!tbl.qrSecret) {
        tbl.qrSecret = makeQrSecret();
        changed = true;
      }
    }
    for (const order of localStore.orders || []) {
      if (!order.source) {
        order.source = 'customer';
        changed = true;
      }
      if (!order.paymentTiming) {
        order.paymentTiming = 'after_serving';
        changed = true;
      }
      if (!order.customerSessionId) {
        order.customerSessionId = `legacy-session-${order.tableNumber || order._id}`;
        changed = true;
      }
      const fallbackItemStatus = defaultItemStatusFromOrder(order.status);
      for (const item of order.items || []) {
        if (!item.status) {
          item.status = fallbackItemStatus;
          item.statusUpdatedAt = order.updatedAt || order.createdAt || new Date().toISOString();
          changed = true;
        }
      }
      if (!Array.isArray(order.statusHistory) || order.statusHistory.length === 0) {
        order.statusHistory = [
          {
            status: order.status || 'Pending',
            actor: order.source === 'customer' ? 'customer' : 'admin',
            note: 'Existing order record',
            timestamp: order.updatedAt || order.createdAt || new Date().toISOString(),
          },
        ];
        changed = true;
      }
    }
    if (changed) {
      saveLocalStore();
    }
    console.log(
      '[DineFlow DB] Local store ready with',
      localStore.menuItems.length,
      'menu items and',
      localStore.tables.length,
      'tables.'
    );
  }
}

// ---------- Settings ----------
export async function getSettings() {
  if (getDbMode() === 'mongodb') {
    let doc = await RestaurantSettings.findOne({ key: 'default' }).lean();
    if (!doc) {
      doc = (await RestaurantSettings.create(DEFAULT_SETTINGS)).toObject();
    }
    return doc;
  }
  const store = loadLocalStore();
  if (!store.settings) {
    store.settings = { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() };
    saveLocalStore();
  }
  return store.settings;
}

export async function updateSettings(updates = {}) {
  const allowed = {};
  for (const field of [
    'restaurantName',
    'address',
    'phone',
    'gstin',
    'upiId',
    'taxRate',
    'allowPrepay',
    'allowPostpay',
  ]) {
    if (updates[field] !== undefined) {
      allowed[field] = updates[field];
    }
  }
  if (getDbMode() === 'mongodb') {
    const doc = await RestaurantSettings.findOneAndUpdate(
      { key: 'default' },
      { $set: allowed },
      { new: true, upsert: true }
    ).lean();
    return doc;
  }
  const store = loadLocalStore();
  store.settings = {
    ...(store.settings || DEFAULT_SETTINGS),
    ...allowed,
    updatedAt: new Date().toISOString(),
  };
  saveLocalStore();
  return store.settings;
}

// ---------- Staff Authentication (Admin & Kitchen) ----------
function getEnvPasscodeForRole(role) {
  if (role === 'admin') return (process.env.ADMIN_PASSCODE || '').trim();
  if (role === 'kitchen') return (process.env.KITCHEN_PASSCODE || '').trim();
  return '';
}

async function getStaffAccount(role) {
  if (getDbMode() === 'mongodb') {
    return StaffAccount.findOne({ role }).lean();
  }
  const store = loadLocalStore();
  return (store.staffAccounts || []).find((a) => a.role === role) || null;
}

export async function getAuthStatus() {
  const [adminAccount, kitchenAccount] = await Promise.all([
    getStaffAccount('admin'),
    getStaffAccount('kitchen'),
  ]);
  const adminEnvSet = Boolean(getEnvPasscodeForRole('admin'));
  const kitchenEnvSet = Boolean(getEnvPasscodeForRole('kitchen'));

  return {
    admin: {
      configured: adminEnvSet || Boolean(adminAccount?.passwordHash),
      needsSetup: !adminEnvSet && !adminAccount?.passwordHash,
      source: adminEnvSet ? 'env' : adminAccount?.passwordHash ? 'database' : 'unconfigured',
    },
    kitchen: {
      configured: kitchenEnvSet || Boolean(kitchenAccount?.passwordHash),
      needsSetup: !kitchenEnvSet && !kitchenAccount?.passwordHash,
      source: kitchenEnvSet ? 'env' : kitchenAccount?.passwordHash ? 'database' : 'unconfigured',
    },
  };
}

export async function bootstrapStaffAccount({ role, passcode, username }) {
  if (!['admin', 'kitchen'].includes(role)) {
    throw createHttpError(400, 'Invalid staff role.');
  }
  const envPass = getEnvPasscodeForRole(role);
  if (envPass) {
    throw createHttpError(409, `${role} passcode is managed via server environment variables.`);
  }
  const existing = await getStaffAccount(role);
  if (existing?.passwordHash) {
    throw createHttpError(409, `The ${role} account has already been configured. Please sign in.`);
  }

  const passwordHash = hashPassword(passcode);
  const cleanUser = username || (role === 'admin' ? 'Admin' : 'Kitchen Staff');

  if (getDbMode() === 'mongodb') {
    const doc = await StaffAccount.create({ role, username: cleanUser, passwordHash });
    return { role: doc.role, username: doc.username };
  }

  const store = loadLocalStore();
  store.staffAccounts = store.staffAccounts || [];
  store.staffAccounts.push({
    _id: genId(),
    role,
    username: cleanUser,
    passwordHash,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  saveLocalStore();
  return { role, username: cleanUser };
}

export async function verifyStaffLogin({ role, passcode }) {
  if (!['admin', 'kitchen'].includes(role)) {
    throw createHttpError(400, 'Invalid staff role.');
  }
  const envPass = getEnvPasscodeForRole(role);
  const account = await getStaffAccount(role);

  if (envPass) {
    if (verifyPlainPasscodeTimingSafe(passcode, envPass)) {
      return { role, username: account?.username || (role === 'admin' ? 'Admin' : 'Kitchen Staff') };
    }
    // Also allow DB-stored rotated passcode if env doesn't match and DB exists for kitchen
    if (role === 'kitchen' && account?.passwordHash && verifyPassword(passcode, account.passwordHash)) {
      return { role, username: account.username || 'Kitchen Staff' };
    }
    throw createHttpError(401, 'Invalid passcode. Please try again.');
  }

  if (!account?.passwordHash) {
    throw createHttpError(409, `${role} passcode is not set up yet. Complete first-run setup.`);
  }

  if (!verifyPassword(passcode, account.passwordHash)) {
    throw createHttpError(401, 'Invalid passcode. Please try again.');
  }

  return { role, username: account.username || (role === 'admin' ? 'Admin' : 'Kitchen Staff') };
}

export async function setKitchenPasscode(passcode) {
  const passwordHash = hashPassword(passcode);
  if (getDbMode() === 'mongodb') {
    await StaffAccount.findOneAndUpdate(
      { role: 'kitchen' },
      { $set: { username: 'Kitchen Staff', passwordHash } },
      { upsert: true, new: true }
    );
    return { updated: true };
  }
  const store = loadLocalStore();
  store.staffAccounts = store.staffAccounts || [];
  const existing = store.staffAccounts.find((a) => a.role === 'kitchen');
  const now = new Date().toISOString();
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.updatedAt = now;
  } else {
    store.staffAccounts.push({
      _id: genId(),
      role: 'kitchen',
      username: 'Kitchen Staff',
      passwordHash,
      createdAt: now,
      updatedAt: now,
    });
  }
  saveLocalStore();
  return { updated: true };
}

// ---------- Tables ----------
export async function getAllTables({ status } = {}) {
  if (getDbMode() === 'mongodb') {
    const query = {};
    if (status && ['Available', 'Occupied', 'Reserved'].includes(status)) {
      query.status = status;
    }
    const tables = await Table.find(query)
      .sort({ tableNumber: 1 })
      .populate('currentOrderId', 'orderNumber status total paymentStatus items createdAt')
      .lean();
    return tables.map((t) => ({
      _id: t._id,
      tableNumber: t.tableNumber,
      label: t.label,
      capacity: t.capacity,
      section: t.section,
      qrSecret: t.qrSecret || '',
      status: t.status,
      customerDetails: t.customerDetails,
      currentOrder: t.currentOrderId && typeof t.currentOrderId === 'object' ? t.currentOrderId : null,
      currentOrderId: t.currentOrderId?._id || t.currentOrderId || null,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
  }

  const store = loadLocalStore();
  return store.tables
    .filter((t) => !status || t.status === status)
    .sort((a, b) => a.tableNumber - b.tableNumber)
    .map((t) => {
      const currentOrder = t.currentOrderId
        ? store.orders.find((o) => o._id === t.currentOrderId) || null
        : null;
      return {
        _id: t._id,
        tableNumber: t.tableNumber,
        label: t.label,
        capacity: t.capacity,
        section: t.section,
        qrSecret: t.qrSecret || '',
        status: t.status,
        customerDetails: t.customerDetails,
        currentOrderId: t.currentOrderId,
        currentOrder: currentOrder
          ? {
              _id: currentOrder._id,
              orderNumber: currentOrder.orderNumber,
              status: currentOrder.status,
              total: currentOrder.total,
              paymentStatus: currentOrder.paymentStatus,
              itemCount: currentOrder.items.reduce((s, i) => s + i.quantity, 0),
              createdAt: currentOrder.createdAt,
            }
          : null,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      };
    });
}

export async function createTable({ tableNumber, capacity = 4, section = 'Main Hall', label }) {
  const num = Number(tableNumber);
  const resolvedLabel = label || `Table ${String(num).padStart(2, '0')}`;
  const qrSecret = makeQrSecret();

  if (getDbMode() === 'mongodb') {
    const existing = await Table.findOne({ tableNumber: num }).lean();
    if (existing) {
      throw createHttpError(409, `Table ${String(num).padStart(2, '0')} already exists.`);
    }
    const created = await Table.create({
      tableNumber: num,
      label: resolvedLabel,
      capacity,
      section,
      qrSecret,
      status: 'Available',
    });
    return created.toObject();
  }

  const store = loadLocalStore();
  if (store.tables.some((t) => t.tableNumber === num)) {
    throw createHttpError(409, `Table ${String(num).padStart(2, '0')} already exists.`);
  }
  const now = new Date().toISOString();
  const table = {
    _id: genId(),
    tableNumber: num,
    label: resolvedLabel,
    capacity,
    section,
    qrSecret,
    status: 'Available',
    customerDetails: { name: '', guests: 0, assignedAt: null },
    assignedWaiter: null,
    currentOrderId: null,
    createdAt: now,
    updatedAt: now,
  };
  store.tables.push(table);
  store.tables.sort((a, b) => a.tableNumber - b.tableNumber);
  saveLocalStore();
  return table;
}

export async function deleteTable(tableId) {
  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(tableId)) throw createHttpError(400, 'Invalid table ID.');
    const table = await Table.findById(tableId);
    if (!table) throw createHttpError(404, 'Table not found.');
    const activeOrder = await Order.findOne({
      table: table._id,
      status: { $in: ['Pending', 'Preparing', 'Ready', 'Served'] },
      paymentStatus: { $ne: 'Paid' },
    }).lean();
    if (activeOrder) {
      throw createHttpError(409, `Cannot delete ${table.label} while an unpaid order (${activeOrder.orderNumber}) is active.`);
    }
    await Table.findByIdAndDelete(table._id);
    return table.toObject();
  }

  const store = loadLocalStore();
  const idx = store.tables.findIndex((t) => t._id === tableId);
  if (idx === -1) throw createHttpError(404, 'Table not found.');
  const table = store.tables[idx];
  const activeOrder = store.orders.find(
    (o) =>
      o.tableNumber === table.tableNumber &&
      ['Pending', 'Preparing', 'Ready', 'Served'].includes(o.status) &&
      o.paymentStatus !== 'Paid'
  );
  if (activeOrder) {
    throw createHttpError(409, `Cannot delete ${table.label} while an unpaid order (${activeOrder.orderNumber}) is active.`);
  }
  store.tables.splice(idx, 1);
  saveLocalStore();
  return table;
}

export async function validateTableQrIdentity(tableNumber, tableToken = '') {
  const table = await getTableByNumber(tableNumber);
  if (tableToken) {
    const a = Buffer.from(String(tableToken));
    const b = Buffer.from(String(table.qrSecret || ''));
    if (a.length !== b.length || a.length === 0 || !crypto.timingSafeEqual(a, b)) {
      throw createHttpError(403, 'Invalid or tampered Table QR code.');
    }
  }
  return table;
}

export async function getTableByNumber(tableNumber) {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1) {
    throw createHttpError(400, 'Invalid table number.');
  }
  const tables = await getAllTables();
  const table = tables.find((t) => t.tableNumber === num);
  if (!table) {
    throw createHttpError(404, `Table ${num} not found.`);
  }
  return table;
}

export async function getPublicTableSummary(tableNumber) {
  const table = await getTableByNumber(tableNumber);
  return {
    tableNumber: table.tableNumber,
    label: table.label,
    capacity: table.capacity,
    section: table.section,
  };
}

export async function updateTableStatus({ tableId, status }) {
  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(tableId)) throw createHttpError(400, 'Invalid table ID.');
    const table = await Table.findById(tableId);
    if (!table) throw createHttpError(404, 'Table not found.');
    if (status === 'Available') {
      if (table.currentOrderId) {
        const order = await Order.findById(table.currentOrderId).lean();
        if (order && order.paymentStatus !== 'Paid' && order.status !== 'Completed') {
          throw createHttpError(409, 'Settle the active order bill before releasing this table.');
        }
      }
      table.customerDetails = { name: '', guests: 0, assignedAt: null };
      table.currentOrderId = null;
      table.assignedWaiter = null;
    }
    table.status = status;
    await table.save();
    return getTableByNumber(table.tableNumber);
  }

  const store = loadLocalStore();
  const table = store.tables.find((t) => t._id === tableId);
  if (!table) throw createHttpError(404, 'Table not found.');
  if (status === 'Available') {
    if (table.currentOrderId) {
      const order = store.orders.find((o) => o._id === table.currentOrderId);
      if (order && order.paymentStatus !== 'Paid' && order.status !== 'Completed') {
        throw createHttpError(409, 'Settle the active order bill before releasing this table.');
      }
    }
    table.customerDetails = { name: '', guests: 0, assignedAt: null };
    table.currentOrderId = null;
    table.assignedWaiter = null;
  }
  table.status = status;
  table.updatedAt = new Date().toISOString();
  saveLocalStore();
  return getTableByNumber(table.tableNumber);
}

// ---------- Menu (Shared Read + Admin CRUD) ----------
export async function getMenuCategories() {
  if (getDbMode() === 'mongodb') {
    const items = await MenuItem.find({}, { category: 1 }).lean();
    const counts = new Map();
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return MENU_CATEGORIES.filter((c) => counts.has(c)).map((category) => ({
      category,
      count: counts.get(category),
    }));
  }
  const store = loadLocalStore();
  const counts = new Map();
  for (const item of store.menuItems) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }
  return MENU_CATEGORIES.filter((c) => counts.has(c)).map((category) => ({
    category,
    count: counts.get(category),
  }));
}

export async function getMenuItems({ category, type, search, availableOnly } = {}) {
  const safeSearch = typeof search === 'string' ? search.trim().toLowerCase() : '';

  if (getDbMode() === 'mongodb') {
    const query = {};
    if (category && category !== 'All') query.category = String(category);
    if (type && ['Veg', 'Non-Veg'].includes(type)) query.type = type;
    if (availableOnly === 'true') query.isAvailable = true;
    const items = await MenuItem.find(query).sort({ category: 1, itemCode: 1 }).lean();
    if (!safeSearch) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(safeSearch) ||
        item.description.toLowerCase().includes(safeSearch) ||
        item.category.toLowerCase().includes(safeSearch)
    );
  }

  const store = loadLocalStore();
  return store.menuItems.filter((item) => {
    if (category && category !== 'All' && item.category !== category) return false;
    if (type && ['Veg', 'Non-Veg'].includes(type) && item.type !== type) return false;
    if (availableOnly === 'true' && !item.isAvailable) return false;
    if (safeSearch) {
      const hay = `${item.name} ${item.description} ${item.category} ${item.itemCode}`.toLowerCase();
      if (!hay.includes(safeSearch)) return false;
    }
    return true;
  });
}

export async function createMenuItem(data) {
  const code = data.itemCode || `CST-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  if (getDbMode() === 'mongodb') {
    const existing = await MenuItem.findOne({ itemCode: code }).lean();
    if (existing) throw createHttpError(409, `Item code ${code} already exists.`);
    const created = await MenuItem.create({
      itemCode: code,
      name: data.name,
      category: data.category,
      type: data.type,
      price: data.price,
      description: data.description || '',
      imageUrl: data.imageUrl || '',
      imageVerified: Boolean(data.imageUrl),
      isAvailable: data.isAvailable !== undefined ? data.isAvailable : true,
    });
    return created.toObject();
  }
  const store = loadLocalStore();
  if (store.menuItems.some((m) => m.itemCode === code)) {
    throw createHttpError(409, `Item code ${code} already exists.`);
  }
  const now = new Date().toISOString();
  const item = {
    _id: genId(),
    itemCode: code,
    name: data.name,
    category: data.category,
    type: data.type,
    price: data.price,
    description: data.description || '',
    imageUrl: data.imageUrl || '',
    imageVerified: Boolean(data.imageUrl),
    isAvailable: data.isAvailable !== undefined ? data.isAvailable : true,
    createdAt: now,
    updatedAt: now,
  };
  store.menuItems.push(item);
  saveLocalStore();
  return item;
}

export async function updateMenuItem(id, updates) {
  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(id)) throw createHttpError(400, 'Invalid menu item ID.');
    const doc = await MenuItem.findByIdAndUpdate(id, { $set: updates }, { new: true }).lean();
    if (!doc) throw createHttpError(404, 'Menu item not found.');
    return doc;
  }
  const store = loadLocalStore();
  const item = store.menuItems.find((m) => m._id === id);
  if (!item) throw createHttpError(404, 'Menu item not found.');
  Object.assign(item, updates, { updatedAt: new Date().toISOString() });
  saveLocalStore();
  return item;
}

export async function deleteMenuItem(id) {
  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(id)) throw createHttpError(400, 'Invalid menu item ID.');
    const deleted = await MenuItem.findByIdAndDelete(id).lean();
    if (!deleted) throw createHttpError(404, 'Menu item not found.');
    return deleted;
  }
  const store = loadLocalStore();
  const idx = store.menuItems.findIndex((m) => m._id === id);
  if (idx === -1) throw createHttpError(404, 'Menu item not found.');
  const [deleted] = store.menuItems.splice(idx, 1);
  saveLocalStore();
  return deleted;
}

// ---------- Orders ----------
export async function getOrders({ status, scope } = {}) {
  if (getDbMode() === 'mongodb') {
    const query = {};
    if (status && ['Pending', 'Preparing', 'Ready', 'Served', 'Completed'].includes(status)) {
      query.status = status;
    } else if (scope === 'active') {
      query.status = { $in: ['Pending', 'Preparing', 'Ready', 'Served'] };
    } else if (scope === 'completed') {
      query.status = 'Completed';
    }
    const rows = await Order.find(query).sort({ createdAt: -1 }).lean();
    return rows.map(normalizeOrderItemsStatus);
  }

  const store = loadLocalStore();
  return store.orders
    .filter((o) => {
      if (status && o.status !== status) return false;
      if (!status && scope === 'active' && o.status === 'Completed') return false;
      if (!status && scope === 'completed' && o.status !== 'Completed') return false;
      return true;
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(normalizeOrderItemsStatus);
}

export async function getOrderById(id) {
  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(id)) throw createHttpError(400, 'Invalid order ID.');
    const order = await Order.findById(id).lean();
    if (!order) throw createHttpError(404, 'Order not found.');
    normalizeOrderItemsStatus(order);
    const payment = await Payment.findOne({ order: order._id }).lean();
    return { ...order, payment: payment || null };
  }

  const store = loadLocalStore();
  const order = store.orders.find((o) => o._id === id);
  if (!order) throw createHttpError(404, 'Order not found.');
  normalizeOrderItemsStatus(order);
  const payment = store.payments.find((p) => p.order === order._id) || null;
  return { ...order, payment };
}

export async function getCustomerOrdersBySession(sessionId, tableNumber = null) {
  if (!sessionId) return [];
  if (getDbMode() === 'mongodb') {
    const query = { customerSessionId: sessionId };
    if (Number.isInteger(Number(tableNumber))) {
      query.tableNumber = Number(tableNumber);
    }
    const orders = await Order.find(query).sort({ createdAt: -1 }).lean();
    return orders.map(normalizeOrderItemsStatus).map(sanitizeOrderForCustomer);
  }
  const store = loadLocalStore();
  return store.orders
    .filter((o) => {
      if (o.customerSessionId !== sessionId) return false;
      if (tableNumber !== null && Number(o.tableNumber) !== Number(tableNumber)) return false;
      return true;
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(normalizeOrderItemsStatus)
    .map(sanitizeOrderForCustomer);
}

export async function createCustomerOrder({
  tableNumber,
  customerSessionId,
  customerName,
  guests,
  items,
  clientRequestId,
  paymentTiming = 'after_serving',
}) {
  if (!customerSessionId) {
    throw createHttpError(401, 'Valid table QR session required.');
  }

  const settings = await getSettings();
  if (paymentTiming === 'before_serving' && !settings.allowPrepay) {
    throw createHttpError(400, 'Pay before serving is currently disabled.');
  }
  if (paymentTiming === 'after_serving' && !settings.allowPostpay) {
    throw createHttpError(400, 'Pay after serving is currently disabled. Please pay before serving.');
  }

  if (getDbMode() === 'mongodb') {
    if (clientRequestId) {
      const existing = await Order.findOne({ clientRequestId }).lean();
      if (existing) {
        if (existing.customerSessionId !== customerSessionId) {
          throw createHttpError(409, 'Order request ID conflict.');
        }
        return {
          order: sanitizeOrderForCustomer(existing),
          rawOrder: existing,
          table: await getPublicTableSummary(existing.tableNumber),
          duplicate: true,
        };
      }
    }

    const table = await Table.findOne({ tableNumber: Number(tableNumber) });
    if (!table) throw createHttpError(404, `Table ${tableNumber} not found.`);
    if (guests > table.capacity) {
      throw createHttpError(
        400,
        `Guest count (${guests}) exceeds Table ${table.label} capacity (${table.capacity} seats).`
      );
    }

    const menuIds = items.map((i) => i.menuItemId);
    if (menuIds.some((id) => !isValidObjectId(id))) {
      throw createHttpError(400, 'Invalid menu item ID in order.');
    }
    const dbMenuItems = await MenuItem.find({ _id: { $in: menuIds } }).lean();
    const menuMap = new Map(dbMenuItems.map((m) => [String(m._id), m]));

    const orderItems = items.map((reqItem) => {
      const menuItem = menuMap.get(String(reqItem.menuItemId));
      if (!menuItem) throw createHttpError(400, 'One or more ordered items no longer exist.');
      if (!menuItem.isAvailable) {
        throw createHttpError(400, `${menuItem.name} is currently unavailable.`);
      }
      return {
        menuItem: menuItem._id,
        itemCode: menuItem.itemCode,
        name: menuItem.name,
        category: menuItem.category,
        type: menuItem.type,
        imageUrl: menuItem.imageUrl || '',
        price: menuItem.price,
        quantity: reqItem.quantity,
        specialInstructions: reqItem.specialInstructions || '',
        itemTotal: roundMoney(menuItem.price * reqItem.quantity),
        status: 'New',
        statusUpdatedAt: new Date(),
      };
    });

    const totals = computeBillTotals(orderItems, settings.taxRate);
    const count = await Order.countDocuments();
    const orderNumber = makeOrderNumber(count + 1);
    const billNumber = makeBillNumber(count + 1);
    const now = new Date();

    const created = await Order.create({
      orderNumber,
      billNumber,
      clientRequestId: clientRequestId || undefined,
      customerSessionId,
      table: table._id,
      tableNumber: table.tableNumber,
      customerDetails: { name: customerName, guests },
      items: orderItems,
      ...totals,
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentTiming: paymentTiming === 'before_serving' ? 'before_serving' : 'after_serving',
      source: 'customer',
      statusHistory: [
        {
          status: 'Pending',
          actor: 'customer',
          note: 'Order placed via Table QR',
          timestamp: now,
        },
      ],
    });

    table.status = 'Occupied';
    table.customerDetails = { name: customerName, guests, assignedAt: now };
    table.currentOrderId = created._id;
    await table.save();

    const rawOrder = created.toObject();
    return {
      order: sanitizeOrderForCustomer(rawOrder),
      rawOrder,
      table: await getTableByNumber(table.tableNumber),
      duplicate: false,
    };
  }

  const store = loadLocalStore();
  if (clientRequestId) {
    const existing = store.orders.find((o) => o.clientRequestId === clientRequestId);
    if (existing) {
      if (existing.customerSessionId !== customerSessionId) {
        throw createHttpError(409, 'Order request ID conflict.');
      }
      return {
        order: sanitizeOrderForCustomer(existing),
        rawOrder: existing,
        table: await getTableByNumber(existing.tableNumber),
        duplicate: true,
      };
    }
  }

  const table = store.tables.find((t) => t.tableNumber === Number(tableNumber));
  if (!table) throw createHttpError(404, `Table ${tableNumber} not found.`);
  if (guests > table.capacity) {
    throw createHttpError(
      400,
      `Guest count (${guests}) exceeds Table ${table.label} capacity (${table.capacity} seats).`
    );
  }

  const menuMap = new Map(store.menuItems.map((m) => [m._id, m]));
  const orderItems = items.map((reqItem) => {
    const menuItem = menuMap.get(String(reqItem.menuItemId));
    if (!menuItem) throw createHttpError(400, 'One or more ordered items no longer exist.');
    if (!menuItem.isAvailable) {
      throw createHttpError(400, `${menuItem.name} is currently unavailable.`);
    }
    return {
      _id: genId(),
      menuItem: menuItem._id,
      itemCode: menuItem.itemCode,
      name: menuItem.name,
      category: menuItem.category,
      type: menuItem.type,
      imageUrl: menuItem.imageUrl || '',
      price: menuItem.price,
      quantity: reqItem.quantity,
      specialInstructions: reqItem.specialInstructions || '',
      itemTotal: roundMoney(menuItem.price * reqItem.quantity),
      status: 'New',
      statusUpdatedAt: new Date().toISOString(),
    };
  });

  const totals = computeBillTotals(orderItems, settings.taxRate);
  store.meta.orderSeq += 1;
  store.meta.billSeq += 1;
  const now = new Date().toISOString();

  const order = {
    _id: genId(),
    orderNumber: makeOrderNumber(store.meta.orderSeq),
    billNumber: makeBillNumber(store.meta.billSeq),
    clientRequestId: clientRequestId || genId(),
    customerSessionId,
    table: table._id,
    tableNumber: table.tableNumber,
    customerDetails: { name: customerName, guests },
    items: orderItems,
    ...totals,
    status: 'Pending',
    paymentStatus: 'Pending',
    paymentTiming: paymentTiming === 'before_serving' ? 'before_serving' : 'after_serving',
    source: 'customer',
    paidAt: null,
    statusHistory: [
      {
        status: 'Pending',
        actor: 'customer',
        note: 'Order placed via Table QR',
        timestamp: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  store.orders.unshift(order);
  table.status = 'Occupied';
  table.customerDetails = { name: customerName, guests, assignedAt: now };
  table.currentOrderId = order._id;
  table.updatedAt = now;
  saveLocalStore();

  return {
    order: sanitizeOrderForCustomer(order),
    rawOrder: order,
    table: await getTableByNumber(table.tableNumber),
    duplicate: false,
  };
}

export async function updateOrderStatus({ orderId, status, actor = 'admin', note = '' }) {
  const defaultNote =
    {
      Pending: 'Order queued',
      Preparing: 'Kitchen started preparing',
      Ready: 'Order ready at kitchen pass',
      Served: 'Served to table',
      Completed: 'Order completed',
    }[status] || `Status changed to ${status}`;

  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(orderId)) throw createHttpError(400, 'Invalid order ID.');
    const order = await Order.findById(orderId);
    if (!order) throw createHttpError(404, 'Order not found.');
    if (actor === 'kitchen' && !['Pending', 'Preparing', 'Ready'].includes(order.status)) {
      throw createHttpError(409, 'Only active kitchen orders can be updated here.');
    }
    if (status === 'Completed' && order.paymentStatus !== 'Paid') {
      throw createHttpError(409, 'Record payment before marking this order as Completed.');
    }
    const previousStatus = order.status;
    if (previousStatus === status) {
      return { order: order.toObject(), previousStatus };
    }
    order.status = status;
    // When whole order status is updated explicitly (e.g., Admin marks whole order Served), align item statuses forward
    const mappedItemStatus = defaultItemStatusFromOrder(status);
    const nowDate = new Date();
    for (const item of order.items || []) {
      if (status === 'Served' || status === 'Completed') {
        item.status = 'Served';
        item.statusUpdatedAt = nowDate;
      } else if (actor === 'kitchen' && status === 'Ready' && item.status !== 'Served') {
        item.status = 'Ready';
        item.statusUpdatedAt = nowDate;
      } else if (actor === 'kitchen' && status === 'Preparing' && (!item.status || item.status === 'New')) {
        item.status = 'Preparing';
        item.statusUpdatedAt = nowDate;
      } else if (!item.status) {
        item.status = mappedItemStatus;
        item.statusUpdatedAt = nowDate;
      }
    }
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status,
      actor,
      note: note || defaultNote,
      timestamp: nowDate,
    });
    await order.save();
    return { order: normalizeOrderItemsStatus(order.toObject()), previousStatus };
  }

  const store = loadLocalStore();
  const order = store.orders.find((o) => o._id === orderId);
  if (!order) throw createHttpError(404, 'Order not found.');
  if (actor === 'kitchen' && !['Pending', 'Preparing', 'Ready'].includes(order.status)) {
    throw createHttpError(409, 'Only active kitchen orders can be updated here.');
  }
  if (status === 'Completed' && order.paymentStatus !== 'Paid') {
    throw createHttpError(409, 'Record payment before marking this order as Completed.');
  }
  const previousStatus = order.status;
  if (previousStatus === status) {
    return { order: normalizeOrderItemsStatus(order), previousStatus };
  }
  const now = new Date().toISOString();
  order.status = status;
  const mappedItemStatus = defaultItemStatusFromOrder(status);
  for (const item of order.items || []) {
    if (status === 'Served' || status === 'Completed') {
      item.status = 'Served';
      item.statusUpdatedAt = now;
    } else if (actor === 'kitchen' && status === 'Ready' && item.status !== 'Served') {
      item.status = 'Ready';
      item.statusUpdatedAt = now;
    } else if (actor === 'kitchen' && status === 'Preparing' && (!item.status || item.status === 'New')) {
      item.status = 'Preparing';
      item.statusUpdatedAt = now;
    } else if (!item.status) {
      item.status = mappedItemStatus;
      item.statusUpdatedAt = now;
    }
  }
  order.statusHistory = order.statusHistory || [];
  order.statusHistory.push({
    status,
    actor,
    note: note || defaultNote,
    timestamp: now,
  });
  order.updatedAt = now;
  saveLocalStore();
  return { order: normalizeOrderItemsStatus(order), previousStatus };
}

export async function updateOrderItemStatus({ orderId, itemId, status, actor = 'kitchen' }) {
  if (actor === 'kitchen' && !['Preparing', 'Ready'].includes(status)) {
    throw createHttpError(403, 'Kitchen can only mark individual dishes as Preparing or Ready.');
  }
  if (!['New', 'Preparing', 'Ready', 'Served'].includes(status)) {
    throw createHttpError(400, 'Invalid dish status.');
  }

  if (getDbMode() === 'mongodb') {
    if (!isValidObjectId(orderId)) throw createHttpError(400, 'Invalid order ID.');
    const order = await Order.findById(orderId);
    if (!order) throw createHttpError(404, 'Order not found.');
    const line = order.items.id(itemId);
    if (!line) throw createHttpError(404, 'Dish not found in this order.');
    if (actor === 'kitchen' && line.status === 'Served') {
      throw createHttpError(409, 'This dish has already been served.');
    }

    const previousOrderStatus = order.status;
    const previousItemStatus = line.status || defaultItemStatusFromOrder(order.status);
    const nowDate = new Date();
    line.status = status;
    line.statusUpdatedAt = nowDate;

    // Ensure every sibling dish retains its OWN independent status (never overwritten!)
    const fallback = defaultItemStatusFromOrder(previousOrderStatus);
    for (const other of order.items) {
      if (String(other._id) !== String(line._id) && !other.status) {
        other.status = fallback;
        other.statusUpdatedAt = nowDate;
      }
    }

    order.status = deriveOrderStatus(order.items, previousOrderStatus);
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status,
      actor,
      note: `${line.name}: ${previousItemStatus} → ${status}`,
      timestamp: nowDate,
    });
    await order.save();
    return {
      order: normalizeOrderItemsStatus(order.toObject()),
      previousStatus: previousOrderStatus,
      itemId: String(line._id),
      itemName: line.name,
      itemStatus: status,
    };
  }

  const store = loadLocalStore();
  const order = store.orders.find((o) => o._id === orderId);
  if (!order) throw createHttpError(404, 'Order not found.');
  normalizeOrderItemsStatus(order);
  const line = order.items.find((i) => String(i._id) === String(itemId));
  if (!line) throw createHttpError(404, 'Dish not found in this order.');
  if (actor === 'kitchen' && line.status === 'Served') {
    throw createHttpError(409, 'This dish has already been served.');
  }

  const previousOrderStatus = order.status;
  const previousItemStatus = line.status || 'New';
  const now = new Date().toISOString();
  line.status = status;
  line.statusUpdatedAt = now;

  // Sibling dishes remain completely untouched
  order.status = deriveOrderStatus(order.items, previousOrderStatus);
  order.statusHistory = order.statusHistory || [];
  order.statusHistory.push({
    status,
    actor,
    note: `${line.name}: ${previousItemStatus} → ${status}`,
    timestamp: now,
  });
  order.updatedAt = now;
  saveLocalStore();

  return {
    order: normalizeOrderItemsStatus(order),
    previousStatus: previousOrderStatus,
    itemId: String(line._id),
    itemName: line.name,
    itemStatus: status,
  };
}

// ---------- Billing (Session-Scoped for Customers, Full for Admin) ----------
export async function generateBill(orderId, { requireSessionId = null } = {}) {
  const [order, settings] = await Promise.all([getOrderById(orderId), getSettings()]);
  if (requireSessionId && order.customerSessionId !== requireSessionId) {
    throw createHttpError(403, 'You can only view bills for your own orders.');
  }
  const taxRate = order.taxRate !== undefined ? order.taxRate : settings.taxRate;
  const totals = computeBillTotals(order.items, taxRate);
  const cgst = roundMoney(totals.tax / 2);
  const sgst = roundMoney(totals.tax - cgst);

  return {
    restaurantName: settings.restaurantName,
    restaurantAddress: settings.address,
    restaurantPhone: settings.phone,
    gstin: settings.gstin,
    upiId: settings.upiId,
    billNumber: order.billNumber || `INV-${order.orderNumber.replace('ORD-', '')}`,
    orderNumber: order.orderNumber,
    orderId: order._id,
    tableNumber: order.tableNumber,
    customerName: order.customerDetails?.name || 'Guest',
    guests: order.customerDetails?.guests || 1,
    createdAt: order.createdAt,
    items: order.items.map((item) => ({
      _id: item._id,
      name: item.name,
      itemCode: item.itemCode,
      type: item.type,
      price: item.price,
      quantity: item.quantity,
      specialInstructions: item.specialInstructions || '',
      itemTotal: roundMoney(item.price * item.quantity),
      status: item.status || defaultItemStatusFromOrder(order.status),
    })),
    subtotal: totals.subtotal,
    taxRate: totals.taxRate,
    cgst,
    sgst,
    tax: totals.tax,
    total: totals.total,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    paymentTiming: order.paymentTiming || 'after_serving',
    source: order.source || 'customer',
    payment: order.payment || null,
  };
}

// ---------- Trusted Server-Side Payment Intents (UPI QR, Card, Cash) ----------
export async function createPaymentIntent({ orderId, customerSessionId, method, paymentTiming }) {
  const [order, settings] = await Promise.all([getOrderById(orderId), getSettings()]);
  if (order.customerSessionId !== customerSessionId) {
    throw createHttpError(403, 'You can only pay for your own orders.');
  }
  if (order.paymentStatus === 'Paid' || order.payment?.status === 'Paid') {
    throw createHttpError(409, `Order ${order.orderNumber} is already paid.`);
  }

  const taxRate = order.taxRate !== undefined ? order.taxRate : settings.taxRate;
  const totals = computeBillTotals(order.items, taxRate);
  const resolvedTiming =
    paymentTiming === 'before_serving' || paymentTiming === 'after_serving'
      ? paymentTiming
      : ['Pending', 'Preparing', 'Ready'].includes(order.status)
      ? 'before_serving'
      : 'after_serving';

  const intentId = makeIntentId();
  const expiresAt = new Date(Date.now() + INTENT_TTL_MS);

  let upiUri = '';
  let qrDataUrl = '';
  if (method === 'UPI') {
    const payeeVpa = encodeURIComponent(settings.upiId || 'dineflow@icici');
    const payeeName = encodeURIComponent(settings.restaurantName || 'DineFlow');
    const txNote = encodeURIComponent(`DineFlow ${order.orderNumber} T${order.tableNumber}`);
    upiUri = `upi://pay?pa=${payeeVpa}&pn=${payeeName}&am=${totals.total.toFixed(2)}&cu=INR&tn=${txNote}&tr=${encodeURIComponent(intentId)}`;
    qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 260,
      margin: 2,
      color: { dark: '#18181B', light: '#FFFFFF' },
    });
  }

  const confirmationToken = signPaymentConfirmation({
    intentId,
    orderId: String(order._id),
    amount: totals.total,
    customerSessionId,
    expiresAt,
  });

  if (getDbMode() === 'mongodb') {
    // Cancel older pending intents for the same order & method
    await PaymentIntent.updateMany(
      { order: order._id, status: 'Pending' },
      { $set: { status: 'Cancelled' } }
    );
    const created = await PaymentIntent.create({
      intentId,
      order: order._id,
      orderNumber: order.orderNumber,
      tableNumber: order.tableNumber,
      customerSessionId,
      method,
      amount: totals.total,
      upiUri,
      status: 'Pending',
      paymentTiming: resolvedTiming,
      expiresAt,
    });
    return {
      intent: created.toObject(),
      qrDataUrl,
      upiId: method === 'UPI' ? settings.upiId : undefined,
      confirmationToken,
    };
  }

  const store = loadLocalStore();
  store.paymentIntents = store.paymentIntents || [];
  for (const prev of store.paymentIntents) {
    if (prev.order === String(order._id) && prev.status === 'Pending') {
      prev.status = 'Cancelled';
    }
  }
  const now = new Date().toISOString();
  const intent = {
    _id: genId(),
    intentId,
    order: String(order._id),
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    customerSessionId,
    method,
    amount: totals.total,
    upiUri,
    status: 'Pending',
    paymentTiming: resolvedTiming,
    referenceNote: '',
    expiresAt: expiresAt.toISOString(),
    confirmedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  store.paymentIntents.unshift(intent);
  saveLocalStore();

  return {
    intent,
    qrDataUrl,
    upiId: method === 'UPI' ? settings.upiId : undefined,
    confirmationToken,
  };
}

export async function confirmPaymentIntent({
  intentId,
  customerSessionId,
  confirmationToken,
  referenceNote = '',
  clientRequestId = '',
}) {
  if (getDbMode() === 'mongodb') {
    const intent = await PaymentIntent.findOne({ intentId });
    if (!intent) throw createHttpError(404, 'Payment session not found.');
    if (intent.customerSessionId !== customerSessionId) {
      throw createHttpError(403, 'Access denied for this payment session.');
    }
    if (intent.status === 'Confirmed') {
      const payment = await Payment.findOne({ order: intent.order }).lean();
      const order = await Order.findById(intent.order).lean();
      return { payment, order, duplicate: true };
    }
    if (intent.status !== 'Pending') {
      throw createHttpError(409, `Payment session is ${intent.status.toLowerCase()}. Please initiate a new payment.`);
    }
    if (new Date() > new Date(intent.expiresAt)) {
      intent.status = 'Expired';
      await intent.save();
      throw createHttpError(410, 'Payment session expired. Please generate a new QR code.');
    }

    const valid = verifyPaymentConfirmation({
      token: confirmationToken,
      intentId: intent.intentId,
      orderId: String(intent.order),
      amount: intent.amount,
      customerSessionId,
      expiresAt: intent.expiresAt,
    });
    if (!valid) {
      throw createHttpError(403, 'Invalid server payment confirmation token.');
    }

    const result = await recordPayment({
      orderId: String(intent.order),
      method: intent.method,
      amount: intent.amount,
      referenceNote:
        referenceNote ||
        (intent.method === 'UPI' ? `Verified UPI Intent ${intent.intentId}` : `Confirmed ${intent.method} payment`),
      clientRequestId: clientRequestId || intent.intentId,
      paidBy: 'customer',
      paymentTiming: intent.paymentTiming,
    });

    intent.status = 'Confirmed';
    intent.referenceNote = referenceNote || '';
    intent.confirmedAt = new Date();
    await intent.save();
    return result;
  }

  const store = loadLocalStore();
  const intent = (store.paymentIntents || []).find((i) => i.intentId === intentId);
  if (!intent) throw createHttpError(404, 'Payment session not found.');
  if (intent.customerSessionId !== customerSessionId) {
    throw createHttpError(403, 'Access denied for this payment session.');
  }
  if (intent.status === 'Confirmed') {
    const payment = store.payments.find((p) => p.order === intent.order) || null;
    const order = store.orders.find((o) => o._id === intent.order) || null;
    return { payment, order, duplicate: true };
  }
  if (intent.status !== 'Pending') {
    throw createHttpError(409, `Payment session is ${intent.status.toLowerCase()}. Please initiate a new payment.`);
  }
  if (Date.now() > new Date(intent.expiresAt).getTime()) {
    intent.status = 'Expired';
    saveLocalStore();
    throw createHttpError(410, 'Payment session expired. Please generate a new QR code.');
  }

  const valid = verifyPaymentConfirmation({
    token: confirmationToken,
    intentId: intent.intentId,
    orderId: String(intent.order),
    amount: intent.amount,
    customerSessionId,
    expiresAt: intent.expiresAt,
  });
  if (!valid) {
    throw createHttpError(403, 'Invalid server payment confirmation token.');
  }

  const result = await recordPayment({
    orderId: String(intent.order),
    method: intent.method,
    amount: intent.amount,
    referenceNote:
      referenceNote ||
      (intent.method === 'UPI' ? `Verified UPI Intent ${intent.intentId}` : `Confirmed ${intent.method} payment`),
    clientRequestId: clientRequestId || intent.intentId,
    paidBy: 'customer',
    paymentTiming: intent.paymentTiming,
  });

  intent.status = 'Confirmed';
  intent.referenceNote = referenceNote || '';
  intent.confirmedAt = new Date().toISOString();
  intent.updatedAt = intent.confirmedAt;
  saveLocalStore();
  return result;
}

// ---------- Payments ----------
export async function getAllPayments() {
  if (getDbMode() === 'mongodb') {
    return Payment.find({}).sort({ paidAt: -1 }).lean();
  }
  const store = loadLocalStore();
  return [...store.payments].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt));
}

export async function recordPayment({
  orderId,
  method,
  amount,
  referenceNote = '',
  clientRequestId = '',
  paidBy = 'admin',
  paymentTiming,
}) {
  const settings = await getSettings();
  const resolveTiming = (order) => {
    if (paymentTiming === 'before_serving' || paymentTiming === 'after_serving') {
      return paymentTiming;
    }
    return ['Pending', 'Preparing', 'Ready'].includes(order.status)
      ? 'before_serving'
      : 'after_serving';
  };

  if (getDbMode() === 'mongodb') {
    if (clientRequestId) {
      const priorByKey = await Payment.findOne({ clientRequestId }).lean();
      if (priorByKey) {
        const order = await Order.findById(priorByKey.order).lean();
        return { payment: priorByKey, order, duplicate: true };
      }
    }
    if (!isValidObjectId(orderId)) throw createHttpError(400, 'Invalid order ID.');
    const order = await Order.findById(orderId);
    if (!order) throw createHttpError(404, 'Order not found.');

    const existing = await Payment.findOne({ order: order._id }).lean();
    if (existing && existing.status === 'Paid') {
      throw createHttpError(409, `Order ${order.orderNumber} is already paid via ${existing.method}.`);
    }

    const taxRate = order.taxRate !== undefined ? order.taxRate : settings.taxRate;
    const billTotals = computeBillTotals(order.items, taxRate);
    if (Math.abs(roundMoney(amount) - billTotals.total) > 0.01) {
      throw createHttpError(
        400,
        `Payment amount (₹${roundMoney(amount).toFixed(2)}) must match the bill total (₹${billTotals.total.toFixed(2)}).`
      );
    }

    const timing = resolveTiming(order);
    const billNumber = order.billNumber || `INV-${order.orderNumber.replace('ORD-', '')}`;
    const now = new Date();
    const payment = await Payment.create({
      order: order._id,
      orderNumber: order.orderNumber,
      billNumber,
      tableNumber: order.tableNumber,
      customerName: order.customerDetails?.name || 'Guest',
      method,
      amount: billTotals.total,
      status: 'Paid',
      paidBy,
      paymentTiming: timing,
      clientRequestId: clientRequestId || undefined,
      referenceNote: referenceNote || '',
      paidAt: now,
    });

    order.subtotal = billTotals.subtotal;
    order.taxRate = billTotals.taxRate;
    order.tax = billTotals.tax;
    order.total = billTotals.total;
    order.billNumber = billNumber;
    order.paymentStatus = 'Paid';
    order.paymentTiming = timing;
    order.paidAt = now;
    // Keep kitchen status active if paid before serving!
    if (order.status === 'Served') {
      order.status = 'Completed';
    }
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: order.status === 'Completed' ? 'Completed' : 'Paid',
      actor: paidBy,
      note: timing === 'before_serving' ? `Prepaid via ${method} (before serving)` : `Paid via ${method}`,
      timestamp: now,
    });
    await order.save();

    return { payment: payment.toObject(), order: order.toObject(), duplicate: false };
  }

  const store = loadLocalStore();
  if (clientRequestId) {
    const priorByKey = store.payments.find((p) => p.clientRequestId === clientRequestId);
    if (priorByKey) {
      const order = store.orders.find((o) => o._id === priorByKey.order) || null;
      return { payment: priorByKey, order, duplicate: true };
    }
  }

  const order = store.orders.find((o) => o._id === orderId);
  if (!order) throw createHttpError(404, 'Order not found.');

  const existing = store.payments.find((p) => p.order === order._id && p.status === 'Paid');
  if (existing) {
    throw createHttpError(409, `Order ${order.orderNumber} is already paid via ${existing.method}.`);
  }

  const taxRate = order.taxRate !== undefined ? order.taxRate : settings.taxRate;
  const billTotals = computeBillTotals(order.items, taxRate);
  if (Math.abs(roundMoney(amount) - billTotals.total) > 0.01) {
    throw createHttpError(
      400,
      `Payment amount (₹${roundMoney(amount).toFixed(2)}) must match the bill total (₹${billTotals.total.toFixed(2)}).`
    );
  }

  const now = new Date().toISOString();
  const timing = resolveTiming(order);
  const billNumber = order.billNumber || `INV-${order.orderNumber.replace('ORD-', '')}`;
  const payment = {
    _id: genId(),
    order: order._id,
    orderNumber: order.orderNumber,
    billNumber,
    tableNumber: order.tableNumber,
    customerName: order.customerDetails?.name || 'Guest',
    method,
    amount: billTotals.total,
    status: 'Paid',
    paidBy,
    paymentTiming: timing,
    clientRequestId: clientRequestId || genId(),
    referenceNote: referenceNote || '',
    paidAt: now,
    createdAt: now,
    updatedAt: now,
  };

  store.payments.unshift(payment);
  order.subtotal = billTotals.subtotal;
  order.taxRate = billTotals.taxRate;
  order.tax = billTotals.tax;
  order.total = billTotals.total;
  order.billNumber = billNumber;
  order.paymentStatus = 'Paid';
  order.paymentTiming = timing;
  order.paidAt = now;
  if (order.status === 'Served') {
    order.status = 'Completed';
  }
  order.statusHistory = order.statusHistory || [];
  order.statusHistory.push({
    status: order.status === 'Completed' ? 'Completed' : 'Paid',
    actor: paidBy,
    note: timing === 'before_serving' ? `Prepaid via ${method} (before serving)` : `Paid via ${method}`,
    timestamp: now,
  });
  order.updatedAt = now;
  saveLocalStore();

  return { payment, order, duplicate: false };
}

// ---------- Kitchen Queue (Strictly Sanitized — Zero PII / Zero Payments) ----------
export async function getKitchenOrders() {
  const allOrders = await getOrders({});
  // Keep any order visible in Kitchen while at least one dish is not yet Served
  const queue = allOrders
    .filter((o) => {
      if (['Pending', 'Preparing', 'Ready'].includes(o.status)) return true;
      return Array.isArray(o.items) && o.items.some((i) => (i.status || 'New') !== 'Served');
    })
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map(sanitizeOrderForKitchen);

  return {
    pending: queue.filter((o) => o.status === 'Pending'),
    preparing: queue.filter((o) => o.status === 'Preparing'),
    ready: queue.filter((o) => o.status === 'Ready'),
    servedTodayCount: allOrders.filter((o) => ['Served', 'Completed'].includes(o.status)).length,
    totalActive: queue.length,
  };
}

// ---------- Admin Overview & Reports ----------
export async function getAdminOverview() {
  const [tables, orders, payments, menuItems, settings] = await Promise.all([
    getAllTables(),
    getOrders({}),
    getAllPayments(),
    getMenuItems({}),
    getSettings(),
  ]);

  const byMethod = { Cash: 0, Card: 0, UPI: 0 };
  const byMethodCount = { Cash: 0, Card: 0, UPI: 0 };
  for (const p of payments) {
    if (p.status === 'Paid' && byMethod[p.method] !== undefined) {
      byMethod[p.method] = roundMoney(byMethod[p.method] + Number(p.amount || 0));
      byMethodCount[p.method] += 1;
    }
  }

  const byCategoryMap = new Map();
  const topItemMap = new Map();
  for (const order of orders) {
    for (const item of order.items || []) {
      const cat = item.category || 'Other';
      byCategoryMap.set(cat, roundMoney((byCategoryMap.get(cat) || 0) + Number(item.itemTotal || 0)));
      const prev = topItemMap.get(item.name) || { name: item.name, category: cat, qty: 0, revenue: 0 };
      prev.qty += Number(item.quantity || 0);
      prev.revenue = roundMoney(prev.revenue + Number(item.itemTotal || 0));
      topItemMap.set(item.name, prev);
    }
  }

  const categoryRevenue = [...byCategoryMap.entries()]
    .map(([category, revenue]) => ({ category, revenue }))
    .sort((a, b) => b.revenue - a.revenue);

  const topItems = [...topItemMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 8);

  const revenueCollected = roundMoney(
    payments.filter((p) => p.status === 'Paid').reduce((sum, p) => sum + Number(p.amount || 0), 0)
  );
  const pendingAmount = roundMoney(
    orders.filter((o) => o.paymentStatus === 'Pending').reduce((sum, o) => sum + Number(o.total || 0), 0)
  );

  const kitchenActivity = [];
  const serviceActivity = [];
  for (const order of orders) {
    const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
    for (const entry of history) {
      const item = {
        id: `${order._id}-${entry.status}-${entry.timestamp}`,
        orderId: order._id,
        orderNumber: order.orderNumber,
        tableNumber: order.tableNumber,
        customerName: order.customerDetails?.name || 'Guest',
        status: entry.status,
        actor: entry.actor,
        note: entry.note || '',
        timestamp: entry.timestamp,
      };
      if (entry.actor === 'kitchen') {
        kitchenActivity.push(item);
      } else {
        serviceActivity.push(item);
      }
    }
  }

  kitchenActivity.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  serviceActivity.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const averageOrderValue =
    orders.length > 0
      ? roundMoney(orders.reduce((sum, o) => sum + Number(o.total || 0), 0) / orders.length)
      : 0;

  return {
    summary: {
      totalOrders: orders.length,
      activeOrders: orders.filter((o) => ['Pending', 'Preparing', 'Ready', 'Served'].includes(o.status)).length,
      pendingOrders: orders.filter((o) => o.status === 'Pending').length,
      preparingOrders: orders.filter((o) => o.status === 'Preparing').length,
      readyOrders: orders.filter((o) => o.status === 'Ready').length,
      servedOrders: orders.filter((o) => o.status === 'Served').length,
      completedOrders: orders.filter((o) => o.status === 'Completed').length,
      totalTables: tables.length,
      occupiedTables: tables.filter((t) => t.status === 'Occupied').length,
      availableTables: tables.filter((t) => t.status === 'Available').length,
      reservedTables: tables.filter((t) => t.status === 'Reserved').length,
      revenueCollected,
      pendingAmount,
      averageOrderValue,
      paidCount: payments.filter((p) => p.status === 'Paid').length,
      pendingBills: orders.filter((o) => o.paymentStatus === 'Pending').length,
      byMethod,
      byMethodCount,
      prepaidOrders: orders.filter((o) => o.paymentTiming === 'before_serving').length,
      postpaidOrders: orders.filter((o) => o.paymentTiming !== 'before_serving').length,
      totalMenuItems: menuItems.length,
      availableMenuItems: menuItems.filter((m) => m.isAvailable).length,
    },
    tables,
    orders,
    payments,
    menuItems,
    settings,
    reports: {
      categoryRevenue,
      topItems,
    },
    kitchenActivity: kitchenActivity.slice(0, 60),
    serviceActivity: serviceActivity.slice(0, 60),
    dbMode: getDbMode(),
  };
}
