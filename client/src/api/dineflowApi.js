// In-memory auth token store (never persisted to localStorage/sessionStorage)
const roleTokens = {
  customer: '',
  kitchen: '',
  admin: '',
};

// In-memory per-table customer session tokens & active table number for strict table scoping
const tableCustomerTokens = new Map();
let activeCustomerTableNumber = null;

export function setRoleToken(role, token) {
  if (role in roleTokens) {
    roleTokens[role] = token || '';
  }
}

export function getRoleToken(role) {
  return roleTokens[role] || '';
}

export function clearRoleToken(role) {
  if (role in roleTokens) {
    roleTokens[role] = '';
  }
  if (role === 'customer') {
    activeCustomerTableNumber = null;
  }
}

export function setCustomerTableToken(tableNumber, token) {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1) return;
  if (token) {
    tableCustomerTokens.set(num, token);
    activeCustomerTableNumber = num;
  } else {
    tableCustomerTokens.delete(num);
  }
}

export function getCustomerTableToken(tableNumber) {
  const num = Number(tableNumber);
  if (!Number.isInteger(num) || num < 1) return '';
  return tableCustomerTokens.get(num) || '';
}

async function apiRequest(url, { role = null, headers = {}, ...options } = {}) {
  const token = role ? getRoleToken(role) : '';
  const authHeader = token ? { Authorization: `Bearer ${token}` } : {};
  const tableHeader =
    role === 'customer' && activeCustomerTableNumber
      ? { 'x-table-number': String(activeCustomerTableNumber) }
      : {};
  const config = {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...tableHeader,
      ...headers,
    },
    ...options,
  };

  let res;
  try {
    res = await fetch(url, config);
  } catch {
    throw new Error('Network error. Please check that the DineFlow server is running.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const dineflowApi = {
  // Health & Auth
  getHealth: () => apiRequest('/api/health'),
  getAuthStatus: () => apiRequest('/api/auth/status'),
  bootstrapStaff: (payload) =>
    apiRequest('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  loginStaff: (payload) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logoutStaff: (role) =>
    apiRequest('/api/auth/logout', {
      method: 'POST',
      role,
    }),
  createCustomerSession: (arg) => {
    const payload =
      arg && typeof arg === 'object'
        ? {
            tableNumber: arg.tableNumber,
            ...(arg.tableToken ? { tableToken: arg.tableToken } : {}),
            ...(arg.resumeSessionToken ? { resumeSessionToken: arg.resumeSessionToken } : {}),
          }
        : { tableNumber: arg };
    return apiRequest('/api/auth/customer-session', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Public Menu & Non-sensitive Table list
  getPublicTables: () => apiRequest('/api/tables'),
  getMenuCategories: () => apiRequest('/api/menu/categories'),
  getMenuItems: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.category && params.category !== 'All') qs.set('category', params.category);
    if (params.type && params.type !== 'All') qs.set('type', params.type);
    if (params.search && params.search.trim()) qs.set('search', params.search.trim());
    if (params.availableOnly) qs.set('availableOnly', 'true');
    const str = qs.toString();
    return apiRequest(str ? `/api/menu?${str}` : '/api/menu');
  },

  // Customer (strictly session-scoped & table-scoped)
  getCustomerContext: () => apiRequest('/api/customer/context', { role: 'customer' }),
  getCustomerOrders: () => apiRequest('/api/customer/orders', { role: 'customer' }),
  placeCustomerOrder: (payload) =>
    apiRequest('/api/customer/orders', {
      method: 'POST',
      role: 'customer',
      body: JSON.stringify(payload),
    }),
  getCustomerBill: (orderId) =>
    apiRequest(`/api/customer/bills/${encodeURIComponent(orderId)}`, { role: 'customer' }),
  createCustomerPaymentIntent: (payload) =>
    apiRequest('/api/customer/payments/intent', {
      method: 'POST',
      role: 'customer',
      body: JSON.stringify(payload),
    }),
  confirmCustomerPaymentIntent: (intentId, payload) =>
    apiRequest(`/api/customer/payments/intent/${encodeURIComponent(intentId)}/confirm`, {
      method: 'POST',
      role: 'customer',
      body: JSON.stringify(payload),
    }),

  // Kitchen (prep-only, zero payment/PII)
  getKitchenOrders: () => apiRequest('/api/kitchen/orders', { role: 'kitchen' }),
  updateKitchenStatus: (orderId, status) =>
    apiRequest(`/api/kitchen/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      role: 'kitchen',
      body: JSON.stringify({ status }),
    }),
  updateKitchenItemStatus: (orderId, itemId, status) =>
    apiRequest(
      `/api/kitchen/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
      {
        method: 'PATCH',
        role: 'kitchen',
        body: JSON.stringify({ status }),
      }
    ),

  // Admin (mandatory login, complete access)
  getAdminOverview: () => apiRequest('/api/admin/overview', { role: 'admin' }),
  updateAdminOrderStatus: (orderId, status, note = '') =>
    apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      role: 'admin',
      body: JSON.stringify({ status, note }),
    }),
  updateAdminItemStatus: (orderId, itemId, status) =>
    apiRequest(
      `/api/admin/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
      {
        method: 'PATCH',
        role: 'admin',
        body: JSON.stringify({ status }),
      }
    ),
  getAdminBill: (orderId) =>
    apiRequest(`/api/admin/bills/${encodeURIComponent(orderId)}`, { role: 'admin' }),
  recordAdminPayment: (payload) =>
    apiRequest('/api/admin/payments', {
      method: 'POST',
      role: 'admin',
      body: JSON.stringify(payload),
    }),
  getAllAdminTableQRCodes: () => apiRequest('/api/admin/tables/qr-codes', { role: 'admin' }),
  createAdminTable: (payload) =>
    apiRequest('/api/admin/tables', {
      method: 'POST',
      role: 'admin',
      body: JSON.stringify(payload),
    }),
  deleteAdminTable: (tableId) =>
    apiRequest(`/api/admin/tables/${encodeURIComponent(tableId)}`, {
      method: 'DELETE',
      role: 'admin',
    }),
  updateAdminTableStatus: (tableId, status) =>
    apiRequest(`/api/admin/tables/${encodeURIComponent(tableId)}/status`, {
      method: 'PATCH',
      role: 'admin',
      body: JSON.stringify({ status }),
    }),
  createAdminMenuItem: (payload) =>
    apiRequest('/api/admin/menu', {
      method: 'POST',
      role: 'admin',
      body: JSON.stringify(payload),
    }),
  updateAdminMenuItem: (id, payload) =>
    apiRequest(`/api/admin/menu/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      role: 'admin',
      body: JSON.stringify(payload),
    }),
  deleteAdminMenuItem: (id) =>
    apiRequest(`/api/admin/menu/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      role: 'admin',
    }),
  getAdminSettings: () => apiRequest('/api/admin/settings', { role: 'admin' }),
  updateAdminSettings: (payload) =>
    apiRequest('/api/admin/settings', {
      method: 'PATCH',
      role: 'admin',
      body: JSON.stringify(payload),
    }),
  updateKitchenPasscode: (passcode) =>
    apiRequest('/api/admin/settings/kitchen-passcode', {
      method: 'PATCH',
      role: 'admin',
      body: JSON.stringify({ passcode }),
    }),
  getTableQR: (tableNumber) =>
    apiRequest(`/api/tables/${encodeURIComponent(tableNumber)}/qr`, { role: 'admin' }),
};

export function parseQRData(rawText) {
  if (!rawText || typeof rawText !== 'string') return { tableNumber: null, tableToken: '' };
  const trimmed = rawText.trim();

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const n = Number(parsed?.tableNumber);
      if (Number.isInteger(n) && n >= 1 && n <= 100) {
        return {
          tableNumber: n,
          tableToken: typeof parsed?.tableToken === 'string' ? parsed.tableToken.trim() : '',
        };
      }
    } catch {
      return { tableNumber: null, tableToken: '' };
    }
  }

  try {
    const candidate =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? new URL(trimmed)
        : trimmed.startsWith('/')
        ? new URL(trimmed, window.location.origin)
        : null;
    if (candidate) {
      const fromQuery = Number(candidate.searchParams.get('table'));
      const token = (candidate.searchParams.get('t') || '').trim();
      if (Number.isInteger(fromQuery) && fromQuery >= 1 && fromQuery <= 100) {
        return { tableNumber: fromQuery, tableToken: token };
      }
      const match = candidate.pathname.match(/\/table\/(\d+)/i);
      if (match) {
        const fromPath = Number(match[1]);
        if (Number.isInteger(fromPath) && fromPath >= 1 && fromPath <= 100) {
          return { tableNumber: fromPath, tableToken: token };
        }
      }
    }
  } catch {
    // Continue to regex checks
  }

  const patternMatch = trimmed.match(/^(?:DINEFLOW:|T-?|TABLE\s*)?(\d{1,3})$/i);
  if (patternMatch) {
    const n = Number(patternMatch[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 100) {
      return { tableNumber: n, tableToken: '' };
    }
  }

  return { tableNumber: null, tableToken: '' };
}

export function parseTableFromQR(rawText) {
  return parseQRData(rawText).tableNumber;
}

export function makeClientRequestId(prefix = 'req') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------- Formatting Utilities (moved from removed waiterApi.js) ----------
export function formatINR(amount) {
  const value = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}
