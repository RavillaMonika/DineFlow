import { MENU_CATEGORIES } from '../models/MenuItem.js';

const ALLOWED_TABLE_STATUSES = ['Available', 'Occupied', 'Reserved'];
const ALLOWED_ORDER_STATUSES = ['Pending', 'Preparing', 'Ready', 'Served', 'Completed'];
const ALLOWED_KITCHEN_STATUSES = ['Preparing', 'Ready'];
const ALLOWED_PAYMENT_METHODS = ['Cash', 'Card', 'UPI'];
const ALLOWED_PAYMENT_STATUSES = ['Pending', 'Paid'];
const ALLOWED_PAYMENT_TIMINGS = ['before_serving', 'after_serving'];
const ALLOWED_STAFF_ROLES = ['admin', 'kitchen'];

export function sanitizeString(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function validateAuthSetup(req, res, next) {
  const { role, passcode, username } = req.body || {};
  if (!ALLOWED_STAFF_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Role must be admin or kitchen.' });
  }
  const cleanPass = typeof passcode === 'string' ? passcode.trim() : '';
  if (cleanPass.length < 6 || cleanPass.length > 64) {
    return res.status(400).json({ error: 'Passcode must be between 6 and 64 characters.' });
  }
  const cleanUser = sanitizeString(username, 80) || (role === 'admin' ? 'Admin' : 'Kitchen Staff');
  req.validated = { role, passcode: cleanPass, username: cleanUser };
  next();
}

export function validateAuthLogin(req, res, next) {
  const { role, passcode } = req.body || {};
  if (!ALLOWED_STAFF_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Role must be admin or kitchen.' });
  }
  const cleanPass = typeof passcode === 'string' ? passcode.trim() : '';
  if (!cleanPass) {
    return res.status(400).json({ error: 'Please enter the passcode.' });
  }
  req.validated = { role, passcode: cleanPass };
  next();
}

export function validateKitchenPasscode(req, res, next) {
  const { passcode } = req.body || {};
  const cleanPass = typeof passcode === 'string' ? passcode.trim() : '';
  if (cleanPass.length < 6 || cleanPass.length > 64) {
    return res.status(400).json({ error: 'Kitchen passcode must be between 6 and 64 characters.' });
  }
  req.validated = { passcode: cleanPass };
  next();
}

export function validateCustomerSession(req, res, next) {
  const tableNumber = Number(req.body?.tableNumber);
  if (!Number.isInteger(tableNumber) || tableNumber < 1 || tableNumber > 100) {
    return res.status(400).json({ error: 'Please scan or choose a valid table number.' });
  }
  const tableToken = sanitizeString(req.body?.tableToken, 128);
  const resumeSessionToken = sanitizeString(req.body?.resumeSessionToken, 1024);
  req.validated = { tableNumber, tableToken, resumeSessionToken };
  next();
}

export function validateCreateTable(req, res, next) {
  const { tableNumber, capacity, section, label } = req.body || {};
  const parsedNum = Number(tableNumber);
  if (!Number.isInteger(parsedNum) || parsedNum < 1 || parsedNum > 100) {
    return res.status(400).json({ error: 'Table number must be an integer between 1 and 100.' });
  }
  const parsedCapacity = capacity === undefined || capacity === '' ? 4 : Number(capacity);
  if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 20) {
    return res.status(400).json({ error: 'Capacity must be between 1 and 20 seats.' });
  }
  const allowedSections = ['Main Hall', 'Window Side', 'Family Lounge', 'Patio'];
  const cleanSection = allowedSections.includes(section) ? section : 'Main Hall';
  const cleanLabel =
    sanitizeString(label, 32) || `Table ${String(parsedNum).padStart(2, '0')}`;
  req.validated = {
    tableNumber: parsedNum,
    capacity: parsedCapacity,
    section: cleanSection,
    label: cleanLabel,
  };
  next();
}

export function validateTableStatus(req, res, next) {
  const { status } = req.body || {};
  if (typeof status !== 'string' || !ALLOWED_TABLE_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${ALLOWED_TABLE_STATUSES.join(', ')}.` });
  }
  req.validated = { status };
  next();
}

export function validateCustomerOrderPayload(req, res, next) {
  const { customerName, guests, items, clientRequestId, paymentTiming } = req.body || {};
  const cleanName = sanitizeString(customerName, 100);
  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
  }
  const parsedGuests = guests === undefined || guests === '' ? 1 : Number(guests);
  if (!Number.isInteger(parsedGuests) || parsedGuests < 1 || parsedGuests > 20) {
    return res.status(400).json({ error: 'Number of guests must be between 1 and 20.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Add at least one menu item to place your order.' });
  }
  if (items.length > 50) {
    return res.status(400).json({ error: 'Maximum 50 line items allowed per order.' });
  }

  const normalizedItems = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') {
      return res.status(400).json({ error: 'Invalid order item format.' });
    }
    const menuItemId = sanitizeString(item.menuItemId || item._id, 64);
    const quantity = Number(item.quantity);
    const specialInstructions = sanitizeString(item.specialInstructions, 240);
    if (!menuItemId || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return res.status(400).json({ error: 'Each item must have a valid ID and quantity (1–99).' });
    }
    normalizedItems.push({ menuItemId, quantity, specialInstructions });
  }

  const timing = ALLOWED_PAYMENT_TIMINGS.includes(paymentTiming)
    ? paymentTiming
    : 'after_serving';

  req.validated = {
    customerName: cleanName,
    guests: parsedGuests,
    items: normalizedItems,
    clientRequestId: sanitizeString(clientRequestId, 80),
    paymentTiming: timing,
  };
  next();
}

export function validateKitchenStatus(req, res, next) {
  const { status } = req.body || {};
  if (typeof status !== 'string' || !ALLOWED_KITCHEN_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Kitchen status must be one of: ${ALLOWED_KITCHEN_STATUSES.join(', ')}.` });
  }
  req.validated = { status, actor: 'kitchen' };
  next();
}

export function validateKitchenItemStatus(req, res, next) {
  const { status } = req.body || {};
  if (typeof status !== 'string' || !ALLOWED_KITCHEN_STATUSES.includes(status)) {
    return res.status(400).json({
      error: `Kitchen can update a dish only to: ${ALLOWED_KITCHEN_STATUSES.join(', ')}.`,
    });
  }
  req.validated = { status, actor: 'kitchen' };
  next();
}

const ALLOWED_ITEM_STATUSES = ['New', 'Preparing', 'Ready', 'Served'];

export function validateAdminItemStatus(req, res, next) {
  const { status } = req.body || {};
  if (typeof status !== 'string' || !ALLOWED_ITEM_STATUSES.includes(status)) {
    return res.status(400).json({
      error: `Dish status must be one of: ${ALLOWED_ITEM_STATUSES.join(', ')}.`,
    });
  }
  req.validated = { status, actor: 'admin' };
  next();
}

export function validateAdminOrderStatus(req, res, next) {
  const { status, note } = req.body || {};
  if (typeof status !== 'string' || !ALLOWED_ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Order status must be one of: ${ALLOWED_ORDER_STATUSES.join(', ')}.` });
  }
  req.validated = { status, actor: 'admin', note: sanitizeString(note, 200) };
  next();
}

export function validatePaymentIntent(req, res, next) {
  const { orderId, method, paymentTiming } = req.body || {};
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return res.status(400).json({ error: 'Order ID is required.' });
  }
  if (!ALLOWED_PAYMENT_METHODS.includes(method)) {
    return res.status(400).json({ error: `Payment method must be one of: ${ALLOWED_PAYMENT_METHODS.join(', ')}.` });
  }
  const cleanTiming = ALLOWED_PAYMENT_TIMINGS.includes(paymentTiming) ? paymentTiming : undefined;
  req.validated = {
    orderId: orderId.trim(),
    method,
    paymentTiming: cleanTiming,
  };
  next();
}

export function validateConfirmPayment(req, res, next) {
  const { confirmationToken, referenceNote, clientRequestId } = req.body || {};
  if (typeof confirmationToken !== 'string' || !confirmationToken.trim()) {
    return res.status(400).json({ error: 'Missing server payment confirmation token.' });
  }
  req.validated = {
    intentId: sanitizeString(req.params.intentId, 80),
    confirmationToken: confirmationToken.trim(),
    referenceNote: sanitizeString(referenceNote, 120),
    clientRequestId: sanitizeString(clientRequestId, 80),
  };
  next();
}

export function validateAdminPayment(req, res, next) {
  const { orderId, method, amount, referenceNote, clientRequestId, paymentTiming } = req.body || {};
  if (typeof orderId !== 'string' || !orderId.trim()) {
    return res.status(400).json({ error: 'Order ID is required to record payment.' });
  }
  if (!ALLOWED_PAYMENT_METHODS.includes(method)) {
    return res.status(400).json({ error: `Payment method must be one of: ${ALLOWED_PAYMENT_METHODS.join(', ')}.` });
  }
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be a positive number.' });
  }
  const cleanTiming = ALLOWED_PAYMENT_TIMINGS.includes(paymentTiming) ? paymentTiming : undefined;

  req.validated = {
    orderId: orderId.trim(),
    method,
    amount: parsedAmount,
    referenceNote: sanitizeString(referenceNote, 120),
    clientRequestId: sanitizeString(clientRequestId, 80),
    paidBy: 'admin',
    paymentTiming: cleanTiming,
  };
  next();
}

export function validatePaymentStatus(req, res, next) {
  const { status } = req.body || {};
  if (!ALLOWED_PAYMENT_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Payment status must be one of: ${ALLOWED_PAYMENT_STATUSES.join(', ')}.` });
  }
  req.validated = { status };
  next();
}

export function validateMenuItem(req, res, next) {
  const isPatch = req.method === 'PATCH' || req.method === 'PUT';
  const body = req.body || {};
  const result = {};

  if (!isPatch || body.name !== undefined) {
    const name = sanitizeString(body.name, 120);
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Dish name must be at least 2 characters.' });
    }
    result.name = name;
  }

  if (!isPatch || body.category !== undefined) {
    if (!MENU_CATEGORIES.includes(body.category)) {
      return res.status(400).json({ error: `Category must be one of: ${MENU_CATEGORIES.join(', ')}.` });
    }
    result.category = body.category;
  }

  if (!isPatch || body.type !== undefined) {
    if (!['Veg', 'Non-Veg'].includes(body.type)) {
      return res.status(400).json({ error: 'Type must be Veg or Non-Veg.' });
    }
    result.type = body.type;
  }

  if (!isPatch || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price < 1 || price > 50000) {
      return res.status(400).json({ error: 'Price must be between ₹1 and ₹50,000.' });
    }
    result.price = Math.round(price * 100) / 100;
  }

  if (body.description !== undefined) {
    result.description = sanitizeString(body.description, 300);
  }
  if (body.imageUrl !== undefined) {
    const url = sanitizeString(body.imageUrl, 500);
    if (url && !/^(\/src\/assets\/|https?:\/\/)/i.test(url)) {
      return res.status(400).json({ error: 'Image URL must be a relative asset path or http(s) URL.' });
    }
    result.imageUrl = url;
    result.imageVerified = Boolean(url);
  }
  if (body.isAvailable !== undefined) {
    result.isAvailable = Boolean(body.isAvailable);
  }
  if (!isPatch && body.itemCode) {
    result.itemCode = sanitizeString(body.itemCode, 24).toUpperCase();
  }

  req.validated = result;
  next();
}

export function validateSettings(req, res, next) {
  const body = req.body || {};
  const result = {};

  if (body.restaurantName !== undefined) {
    const v = sanitizeString(body.restaurantName, 120);
    if (v.length < 2) return res.status(400).json({ error: 'Restaurant name must be at least 2 characters.' });
    result.restaurantName = v;
  }
  if (body.address !== undefined) result.address = sanitizeString(body.address, 240);
  if (body.phone !== undefined) result.phone = sanitizeString(body.phone, 40);
  if (body.gstin !== undefined) result.gstin = sanitizeString(body.gstin, 32).toUpperCase();
  if (body.upiId !== undefined) {
    const upi = sanitizeString(body.upiId, 100);
    if (upi && !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi)) {
      return res.status(400).json({ error: 'Please enter a valid Merchant UPI ID (e.g. dineflow@icici).' });
    }
    result.upiId = upi;
  }
  if (body.taxRate !== undefined) {
    const rate = Number(body.taxRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 0.28) {
      return res.status(400).json({ error: 'Tax rate must be between 0% and 28% (0 to 0.28).' });
    }
    result.taxRate = Math.round(rate * 10000) / 10000;
  }
  if (body.allowPrepay !== undefined) result.allowPrepay = Boolean(body.allowPrepay);
  if (body.allowPostpay !== undefined) result.allowPostpay = Boolean(body.allowPostpay);

  req.validated = result;
  next();
}
