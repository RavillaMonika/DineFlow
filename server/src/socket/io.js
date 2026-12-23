import { Server } from 'socket.io';
import { verifyToken } from '../middleware/auth.js';

let ioInstance = null;
const connectedClients = new Map(); // socketId -> { role, tableNumber, sessionId }

function defaultItemStatusFromOrder(orderStatus) {
  if (orderStatus === 'Preparing') return 'Preparing';
  if (orderStatus === 'Ready') return 'Ready';
  if (orderStatus === 'Served' || orderStatus === 'Completed') return 'Served';
  return 'New';
}

export function sanitizeOrderForKitchen(order) {
  if (!order) return null;
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    _id: order._id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: items.map((item) => ({
      _id: item._id,
      name: item.name,
      category: item.category,
      type: item.type,
      quantity: item.quantity,
      specialInstructions: item.specialInstructions || '',
      status: item.status || defaultItemStatusFromOrder(order.status),
      statusUpdatedAt: item.statusUpdatedAt || order.updatedAt || order.createdAt,
    })),
  };
}

export function sanitizeOrderForCustomer(order) {
  if (!order) return null;
  const copy = { ...order };
  delete copy.waiter;
  delete copy.waiterName;
  if (Array.isArray(copy.items)) {
    copy.items = copy.items.map((item) => ({
      ...item,
      status: item.status || defaultItemStatusFromOrder(order.status),
      statusUpdatedAt: item.statusUpdatedAt || order.updatedAt || order.createdAt,
    }));
  }
  return copy;
}

function computePresence() {
  const counts = { customer: 0, kitchen: 0, admin: 0, total: 0 };
  for (const meta of connectedClients.values()) {
    counts.total += 1;
    if (counts[meta.role] !== undefined) {
      counts[meta.role] += 1;
    }
  }
  return counts;
}

function emitPresenceToAdmin() {
  if (!ioInstance) return;
  ioInstance.to('role:admin').emit('presence:updated', computePresence());
}

export function initSocketIO(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        return callback(null, true);
      },
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    },
    transports: ['websocket', 'polling'],
  });

  // Strict RBAC handshake authentication: reject unauthenticated or invalid tokens
  ioInstance.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token.trim()
        : '';
    const claims = verifyToken(token);
    if (!claims || !claims.role || !['customer', 'kitchen', 'admin'].includes(claims.role)) {
      return next(new Error('Unauthorized'));
    }
    socket.data.auth = claims;
    return next();
  });

  ioInstance.on('connection', (socket) => {
    const claims = socket.data.auth;
    const role = claims.role;
    const tableNumber =
      role === 'customer' && Number.isInteger(Number(claims.tableNumber))
        ? Number(claims.tableNumber)
        : null;
    const sessionId =
      role === 'customer' && typeof claims.sessionId === 'string'
        ? claims.sessionId
        : null;

    connectedClients.set(socket.id, { role, tableNumber, sessionId });

    if (role === 'admin') {
      socket.join('role:admin');
    } else if (role === 'kitchen') {
      socket.join('role:kitchen');
    } else if (role === 'customer' && sessionId) {
      socket.join(`session:${sessionId}`);
    }

    socket.on('disconnect', () => {
      connectedClients.delete(socket.id);
      emitPresenceToAdmin();
    });

    emitPresenceToAdmin();
  });

  console.log('[DineFlow Socket.IO] Authenticated real-time server initialized.');
  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function getPresence() {
  return computePresence();
}

export function emitTableUpdated(table, action = 'updated') {
  if (!ioInstance || !table) return;
  ioInstance.to('role:admin').emit('table:updated', { table, action });
}

export function emitMenuUpdated(item, action = 'updated') {
  if (!ioInstance) return;
  ioInstance.to('role:admin').emit('menu:updated', { item, action });
}

export function emitOrderCreated(order) {
  if (!ioInstance || !order) return;
  const timestamp = new Date().toISOString();

  ioInstance.to('role:admin').emit('order:created', { order, timestamp });

  const kitchenOrder = sanitizeOrderForKitchen(order);
  ioInstance.to('role:kitchen').emit('order:created', { order: kitchenOrder, timestamp });

  if (order.customerSessionId) {
    ioInstance.to(`session:${order.customerSessionId}`).emit('order:created', {
      order: sanitizeOrderForCustomer(order),
      timestamp,
    });
  }
}

export function emitOrderUpdated(order) {
  if (!ioInstance || !order) return;
  const timestamp = new Date().toISOString();

  ioInstance.to('role:admin').emit('order:updated', { order, timestamp });

  const kitchenOrder = sanitizeOrderForKitchen(order);
  ioInstance.to('role:kitchen').emit('order:updated', { order: kitchenOrder, timestamp });

  if (order.customerSessionId) {
    ioInstance.to(`session:${order.customerSessionId}`).emit('order:updated', {
      order: sanitizeOrderForCustomer(order),
      timestamp,
    });
  }
}

export function emitOrderStatusChanged(
  order,
  { actor = 'system', previousStatus = '', itemId = '', itemName = '', itemStatus = '' } = {}
) {
  if (!ioInstance || !order) return;
  const timestamp = new Date().toISOString();
  const extra = itemId ? { itemId, itemName, itemStatus } : {};

  ioInstance.to('role:admin').emit('order:status_changed', {
    order,
    orderId: order._id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    previousStatus,
    status: order.status,
    actor,
    timestamp,
    ...extra,
  });

  const kitchenOrder = sanitizeOrderForKitchen(order);
  ioInstance.to('role:kitchen').emit('order:status_changed', {
    order: kitchenOrder,
    orderId: order._id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    previousStatus,
    status: order.status,
    actor,
    timestamp,
    ...extra,
  });

  if (order.customerSessionId) {
    ioInstance.to(`session:${order.customerSessionId}`).emit('order:status_changed', {
      order: sanitizeOrderForCustomer(order),
      orderId: order._id,
      orderNumber: order.orderNumber,
      tableNumber: order.tableNumber,
      previousStatus,
      status: order.status,
      actor,
      timestamp,
      ...extra,
    });
  }
}

export function emitPaymentRecorded(payment, order) {
  if (!ioInstance || !order) return;
  const timestamp = new Date().toISOString();

  ioInstance.to('role:admin').emit('payment:recorded', {
    payment,
    order,
    orderId: order._id,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber,
    timestamp,
  });

  if (order.customerSessionId) {
    ioInstance.to(`session:${order.customerSessionId}`).emit('payment:recorded', {
      payment,
      order: sanitizeOrderForCustomer(order),
      orderId: order._id,
      orderNumber: order.orderNumber,
      tableNumber: order.tableNumber,
      timestamp,
    });
  }
}
