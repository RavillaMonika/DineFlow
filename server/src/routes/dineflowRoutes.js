import express from 'express';
import * as ctrl from '../controllers/dineflowController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  validateAuthSetup,
  validateAuthLogin,
  validateKitchenPasscode,
  validateCustomerSession,
  validateCreateTable,
  validateCustomerOrderPayload,
  validateKitchenStatus,
  validateKitchenItemStatus,
  validateAdminItemStatus,
  validateAdminOrderStatus,
  validatePaymentIntent,
  validateConfirmPayment,
  validateAdminPayment,
  validateTableStatus,
  validateMenuItem,
  validateSettings,
} from '../middleware/validate.js';

// Authentication & session minting
export const authRoutes = express.Router();
authRoutes.get('/status', ctrl.getAuthStatus);
authRoutes.post('/bootstrap', validateAuthSetup, ctrl.bootstrapStaff);
authRoutes.post('/login', validateAuthLogin, ctrl.loginStaff);
authRoutes.get('/me', requireAuth, ctrl.getCurrentAuth);
authRoutes.post('/logout', ctrl.logoutStaff);
authRoutes.post('/customer-session', validateCustomerSession, ctrl.createCustomerSession);

// Shared read-only menu (public for QR diners and authenticated dashboards)
export const menuRoutes = express.Router();
menuRoutes.get('/categories', ctrl.getMenuCategories);
menuRoutes.get('/', ctrl.getMenuItems);

// Public non-sensitive table list (for QR picker only — no customer names, orders, or secrets)
export const tableQrRoutes = express.Router();
tableQrRoutes.get('/', ctrl.getPublicTableList);
tableQrRoutes.get('/:tableNumber/qr', requireRole('admin'), ctrl.getTableQRCode);

// Customer Dashboard API (STRICTLY scoped to caller's own table & QR session)
export const customerRoutes = express.Router();
customerRoutes.use(requireRole('customer'));
customerRoutes.get('/context', ctrl.getCustomerContext);
customerRoutes.get('/orders', ctrl.getCustomerOrders);
customerRoutes.post('/orders', validateCustomerOrderPayload, ctrl.createCustomerOrder);
customerRoutes.get('/bills/:orderId', ctrl.getCustomerBill);
customerRoutes.post('/payments/intent', validatePaymentIntent, ctrl.createCustomerPaymentIntent);
customerRoutes.post(
  '/payments/intent/:intentId/confirm',
  validateConfirmPayment,
  ctrl.confirmCustomerPaymentIntent
);

// Kitchen Dashboard API (STRICTLY prep-only data; ZERO payment/PII access)
export const kitchenRoutes = express.Router();
kitchenRoutes.use(requireRole('kitchen'));
kitchenRoutes.get('/orders', ctrl.getKitchenOrders);
kitchenRoutes.patch('/orders/:id/status', validateKitchenStatus, ctrl.updateKitchenOrderStatus);
kitchenRoutes.patch(
  '/orders/:id/items/:itemId/status',
  validateKitchenItemStatus,
  ctrl.updateKitchenItemStatus
);

// Admin Dashboard API (MANDATORY Admin login; complete restaurant access)
export const adminRoutes = express.Router();
adminRoutes.use(requireRole('admin'));
adminRoutes.get('/overview', ctrl.getAdminOverview);
adminRoutes.patch('/orders/:id/status', validateAdminOrderStatus, ctrl.updateAdminOrderStatus);
adminRoutes.patch(
  '/orders/:id/items/:itemId/status',
  validateAdminItemStatus,
  ctrl.updateAdminItemStatus
);
adminRoutes.get('/bills/:orderId', ctrl.getAdminBill);
adminRoutes.post('/payments', validateAdminPayment, ctrl.recordAdminPayment);
adminRoutes.get('/tables/qr-codes', ctrl.getAllAdminTableQRCodes);
adminRoutes.post('/tables', validateCreateTable, ctrl.createAdminTable);
adminRoutes.delete('/tables/:id', ctrl.deleteAdminTable);
adminRoutes.patch('/tables/:id/status', validateTableStatus, ctrl.updateAdminTableStatus);
adminRoutes.post('/menu', validateMenuItem, ctrl.createAdminMenuItem);
adminRoutes.patch('/menu/:id', validateMenuItem, ctrl.updateAdminMenuItem);
adminRoutes.delete('/menu/:id', ctrl.deleteAdminMenuItem);
adminRoutes.get('/settings', ctrl.getAdminSettings);
adminRoutes.patch('/settings', validateSettings, ctrl.updateAdminSettings);
adminRoutes.patch('/settings/kitchen-passcode', validateKitchenPasscode, ctrl.updateKitchenPasscode);
