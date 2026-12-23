import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardList,
  ChefHat,
  Grid2x2,
  UtensilsCrossed,
  Receipt,
  BarChart3,
  Settings,
  RefreshCw,
  QrCode,
  Search,
  Menu,
  X,
  LogOut,
  CheckCircle2,
  Plus,
  Trash2,
  Edit3,
  Lock,
  ArrowLeft,
  Download,
  Printer,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  dineflowApi,
  formatINR,
  formatDateTime,
  formatTime,
  clearRoleToken,
  makeClientRequestId,
} from '../../api/dineflowApi.js';
import { useRealtimeSocket } from '../../socket/useRealtimeSocket.js';
import StatusText from '../../components/StatusText.jsx';
import DietMark from '../../components/DietMark.jsx';
import TableQRModal from '../../components/TableQRModal.jsx';
import StaffAuthGate from '../../components/StaffAuthGate.jsx';

const MENU_CATEGORIES = [
  'Soups',
  'Starters',
  'Chinese',
  'Indian Main Course',
  'Biryani and Rice',
  'Momos',
  'Indian Breads',
  'Desserts',
  'Beverages',
];

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'kitchen', label: 'Kitchen Status', icon: ChefHat },
  { id: 'tables', label: 'Tables & QR', icon: Grid2x2 },
  { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
  { id: 'payments', label: 'Transactions', icon: Receipt },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function AdminApp({ onBack, onOpenCustomerTable, onNotify }) {
  const [authToken, setAuthToken] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Orders filters & actions
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('All');
  const [busyOrderId, setBusyOrderId] = useState('');
  const [busyDishKey, setBusyDishKey] = useState('');
  const [expandedOrderIds, setExpandedOrderIds] = useState({});
  const [billModalOrderId, setBillModalOrderId] = useState('');
  const [billModalData, setBillModalData] = useState(null);
  const [adminPayMethod, setAdminPayMethod] = useState('Cash');
  const [adminPayNote, setAdminPayNote] = useState('');
  const [recordingPay, setRecordingPay] = useState(false);

  // Tables & Dynamic QR Manager
  const [qrTableNum, setQrTableNum] = useState(null);
  const [tableQRCodes, setTableQRCodes] = useState({});
  const [loadingQRCodes, setLoadingQRCodes] = useState(false);
  const [busyTableId, setBusyTableId] = useState('');
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [savingTable, setSavingTable] = useState(false);
  const [newTableForm, setNewTableForm] = useState({
    tableNumber: '',
    capacity: '4',
    section: 'Main Hall',
    label: '',
  });

  // Menu Management
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('All');
  const [menuFormOpen, setMenuFormOpen] = useState(false);
  const [editingDish, setEditingDish] = useState(null);
  const [dishForm, setDishForm] = useState({
    name: '',
    category: 'Starters',
    type: 'Veg',
    price: '',
    description: '',
    isAvailable: true,
  });
  const [savingDish, setSavingDish] = useState(false);

  // Settings
  const [settingsForm, setSettingsForm] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newKitchenPasscode, setNewKitchenPasscode] = useState('');
  const [savingKitchenPass, setSavingKitchenPass] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!authToken) return;
    setError('');
    try {
      const data = await dineflowApi.getAdminOverview();
      setOverview(data);
      setSettingsForm((prev) => prev || data.settings);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        clearRoleToken('admin');
        setAuthToken('');
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  const loadTableQRCodes = useCallback(async () => {
    if (!authToken) return;
    setLoadingQRCodes(true);
    try {
      const list = await dineflowApi.getAllAdminTableQRCodes();
      const map = {};
      for (const qr of list || []) {
        map[qr.tableNumber] = qr;
      }
      setTableQRCodes(map);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingQRCodes(false);
    }
  }, [authToken, onNotify]);

  useEffect(() => {
    if (!authToken) return;
    setLoading(true);
    loadOverview();
  }, [authToken, loadOverview]);

  useEffect(() => {
    if (authToken && activeTab === 'tables') {
      loadTableQRCodes();
    }
  }, [authToken, activeTab, loadTableQRCodes]);

  const { connected, presence } = useRealtimeSocket({
    token: authToken,
    handlers: {
      onOrderCreated: () => loadOverview(),
      onOrderUpdated: () => loadOverview(),
      onOrderStatusChanged: () => {
        loadOverview();
        if (billModalOrderId) {
          dineflowApi
            .getAdminBill(billModalOrderId)
            .then((data) => setBillModalData(data))
            .catch(() => {});
        }
      },
      onPaymentRecorded: () => loadOverview(),
      onTableUpdated: () => {
        loadOverview();
        if (activeTab === 'tables') loadTableQRCodes();
      },
      onMenuUpdated: () => loadOverview(),
      onReconnect: () => {
        loadOverview();
        if (activeTab === 'tables') loadTableQRCodes();
      },
    },
  });

  useEffect(() => {
    if (!billModalOrderId || !authToken) {
      setBillModalData(null);
      return undefined;
    }
    let active = true;
    dineflowApi
      .getAdminBill(billModalOrderId)
      .then((data) => {
        if (active) setBillModalData(data);
      })
      .catch((err) => onNotify(err.message, 'error'));
    return () => {
      active = false;
    };
  }, [billModalOrderId, authToken, onNotify]);

  async function handleSignOut() {
    try {
      await dineflowApi.logoutStaff('admin');
    } catch {
      // ignore
    }
    clearRoleToken('admin');
    setAuthToken('');
    setOverview(null);
    setSettingsForm(null);
  }

  async function handleUpdateOrderStatus(order, status) {
    setBusyOrderId(order._id);
    try {
      const res = await dineflowApi.updateAdminOrderStatus(order._id, status);
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusyOrderId('');
    }
  }

  async function handleUpdateDishStatus(orderId, item, nextStatus) {
    const key = `${orderId}:${item._id}`;
    setBusyDishKey(key);
    try {
      const res = await dineflowApi.updateAdminItemStatus(orderId, item._id, nextStatus);
      onNotify(res.message);
      await loadOverview();
      if (billModalOrderId === orderId) {
        const refreshed = await dineflowApi.getAdminBill(orderId);
        setBillModalData(refreshed);
      }
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusyDishKey('');
    }
  }

  function toggleOrderExpanded(orderId) {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  }

  function openAddTableModal() {
    const nums = (overview?.tables || []).map((t) => Number(t.tableNumber)).filter(Boolean);
    const nextNum = nums.length > 0 ? Math.max(...nums) + 1 : 1;
    setNewTableForm({
      tableNumber: String(nextNum),
      capacity: '4',
      section: 'Main Hall',
      label: '',
    });
    setAddTableOpen(true);
  }

  async function handleCreateTable(e) {
    e.preventDefault();
    if (savingTable) return;
    setSavingTable(true);
    try {
      const res = await dineflowApi.createAdminTable({
        tableNumber: Number(newTableForm.tableNumber),
        capacity: Number(newTableForm.capacity) || 4,
        section: newTableForm.section.trim() || 'Main Hall',
        label: newTableForm.label.trim() || undefined,
      });
      if (res.qr) {
        setTableQRCodes((prev) => ({ ...prev, [res.qr.tableNumber]: res.qr }));
      }
      onNotify(res.message);
      setAddTableOpen(false);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingTable(false);
    }
  }

  async function handleDeleteTable(table) {
    setBusyTableId(table._id);
    try {
      const res = await dineflowApi.deleteAdminTable(table._id);
      setTableQRCodes((prev) => {
        const next = { ...prev };
        delete next[table.tableNumber];
        return next;
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusyTableId('');
    }
  }

  function handleDownloadQR(qr) {
    if (!qr?.dataUrl) return;
    const link = document.createElement('a');
    link.href = qr.dataUrl;
    link.download = `DineFlow-Table-${String(qr.tableNumber).padStart(2, '0')}-QR.png`;
    link.click();
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!billModalData || recordingPay) return;
    setRecordingPay(true);
    try {
      const res = await dineflowApi.recordAdminPayment({
        orderId: billModalData.orderId,
        method: adminPayMethod,
        amount: billModalData.total,
        referenceNote: adminPayNote.trim(),
        clientRequestId: makeClientRequestId('adm-pay'),
      });
      onNotify(res.message);
      setAdminPayNote('');
      const refreshed = await dineflowApi.getAdminBill(billModalData.orderId);
      setBillModalData(refreshed);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setRecordingPay(false);
    }
  }

  async function handleTableStatus(table, status) {
    setBusyTableId(table._id);
    try {
      const res = await dineflowApi.updateAdminTableStatus(table._id, status);
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusyTableId('');
    }
  }

  function openNewDishModal() {
    setEditingDish(null);
    setDishForm({
      name: '',
      category: 'Starters',
      type: 'Veg',
      price: '',
      description: '',
      isAvailable: true,
    });
    setMenuFormOpen(true);
  }

  function openEditDishModal(dish) {
    setEditingDish(dish);
    setDishForm({
      name: dish.name,
      category: dish.category,
      type: dish.type,
      price: String(dish.price),
      description: dish.description || '',
      isAvailable: Boolean(dish.isAvailable),
    });
    setMenuFormOpen(true);
  }

  async function handleSaveDish(e) {
    e.preventDefault();
    setSavingDish(true);
    try {
      const payload = {
        name: dishForm.name.trim(),
        category: dishForm.category,
        type: dishForm.type,
        price: Number(dishForm.price),
        description: dishForm.description.trim(),
        isAvailable: Boolean(dishForm.isAvailable),
      };
      const res = editingDish
        ? await dineflowApi.updateAdminMenuItem(editingDish._id, payload)
        : await dineflowApi.createAdminMenuItem(payload);
      onNotify(res.message);
      setMenuFormOpen(false);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingDish(false);
    }
  }

  async function handleToggleAvailability(dish) {
    try {
      const res = await dineflowApi.updateAdminMenuItem(dish._id, {
        isAvailable: !dish.isAvailable,
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleDeleteDish(dish) {
    try {
      const res = await dineflowApi.deleteAdminMenuItem(dish._id);
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const res = await dineflowApi.updateAdminSettings({
        restaurantName: settingsForm.restaurantName,
        address: settingsForm.address,
        phone: settingsForm.phone,
        gstin: settingsForm.gstin,
        upiId: settingsForm.upiId,
        taxRate: Number(settingsForm.taxRate),
        allowPrepay: Boolean(settingsForm.allowPrepay),
        allowPostpay: Boolean(settingsForm.allowPostpay),
      });
      setSettingsForm(res.settings);
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveKitchenPasscode(e) {
    e.preventDefault();
    if (newKitchenPasscode.trim().length < 6) {
      onNotify('Kitchen passcode must be at least 6 characters.', 'error');
      return;
    }
    setSavingKitchenPass(true);
    try {
      const res = await dineflowApi.updateKitchenPasscode(newKitchenPasscode.trim());
      setNewKitchenPasscode('');
      onNotify(res.message);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingKitchenPass(false);
    }
  }

  if (!authToken) {
    return (
      <StaffAuthGate
        role="admin"
        onBack={onBack}
        onAuthenticated={({ token }) => {
          setAuthToken(token);
          onNotify('Signed in to Admin Dashboard.');
        }}
      />
    );
  }

  const filteredOrders = (overview?.orders || []).filter((o) => {
    if (orderStatusFilter !== 'All' && o.status !== orderStatusFilter) return false;
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      (o.customerDetails?.name || '').toLowerCase().includes(q) ||
      String(o.tableNumber).includes(q)
    );
  });

  const filteredMenu = (overview?.menuItems || []).filter((m) => {
    if (menuCategoryFilter !== 'All' && m.category !== menuCategoryFilter) return false;
    const q = menuSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      (m.itemCode || '').toLowerCase().includes(q)
    );
  });

  const s = overview?.summary;
  const totalRev = Math.max(s?.revenueCollected || 0, 1);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            DineFlow Admin
          </span>
        </div>

        <nav aria-label="Admin navigation" className="flex-1 space-y-1 p-3 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3 text-xs text-slate-500">
          <div>
            <p className="font-medium text-slate-800">
              {overview?.dbMode === 'mongodb' ? 'MongoDB Atlas' : 'Local Store Mode'}
            </p>
            <p className="mt-0.5 tabular-nums">
              {connected ? 'Live sync active' : 'Reconnecting'}
              {presence ? ` · ${presence.total} connected` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/30" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 max-w-[80vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-display text-lg font-bold text-slate-900">DineFlow Admin</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md p-2 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-3 space-y-2">
              {onBack && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onBack();
                  }}
                  className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Home
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="lg:pl-64 flex min-h-screen flex-col">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open admin menu"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base font-semibold text-slate-900 sm:text-lg">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Overview'}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                loadOverview();
                onNotify('Admin data refreshed.');
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {error && (
            <div className="mb-6 rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading || !overview ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : (
            <>
              {/* OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {[
                      {
                        label: 'Revenue collected',
                        value: formatINR(s.revenueCollected),
                        sub: `${s.paidCount} settled · ${formatINR(s.pendingAmount)} pending`,
                      },
                      {
                        label: 'Total orders',
                        value: s.totalOrders,
                        sub: `${s.activeOrders} active · avg ${formatINR(s.averageOrderValue)}`,
                      },
                      {
                        label: 'Kitchen queue',
                        value: s.pendingOrders + s.preparingOrders + s.readyOrders,
                        sub: `${s.pendingOrders} new · ${s.preparingOrders} prep · ${s.readyOrders} ready`,
                      },
                      {
                        label: 'Occupied tables',
                        value: `${s.occupiedTables} / ${s.totalTables}`,
                        sub: `${s.availableTables} available · ${s.reservedTables} reserved`,
                      },
                    ].map((card) => (
                      <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5">
                        <p className="text-xs font-medium text-slate-500">{card.label}</p>
                        <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                          {card.value}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">{card.sub}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-slate-900">
                          Collections by Method
                        </h2>
                        <p className="text-xs text-slate-500">
                          {s.prepaidOrders} prepaid · {s.postpaidOrders} pay after serving
                        </p>
                      </div>
                      {['UPI', 'Card', 'Cash'].map((m) => {
                        const val = s.byMethod?.[m] || 0;
                        const pct = s.revenueCollected > 0 ? Math.round((val / totalRev) * 100) : 0;
                        return (
                          <div key={m} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-slate-700">{m}</span>
                              <span className="font-mono text-slate-900 tabular-nums">
                                {formatINR(val)} · {pct}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100">
                              <div
                                className="h-2 rounded-full bg-slate-900 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </section>

                    <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white">
                      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                        <h2 className="font-display text-sm font-semibold text-slate-900">
                          Recent Order & Kitchen Activity
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab('orders')}
                          className="text-xs font-medium text-slate-700 hover:underline"
                        >
                          Manage orders
                        </button>
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {[...overview.kitchenActivity, ...overview.serviceActivity]
                          .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
                          .slice(0, 7)
                          .map((act) => (
                            <li key={act.id} className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate">
                                  {act.orderNumber} · T-{String(act.tableNumber).padStart(2, '0')} · {act.note}
                                </p>
                                <p className="text-slate-500 capitalize">
                                  {act.actor} · {act.customerName}
                                </p>
                              </div>
                              <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                {formatTime(act.timestamp)}
                              </span>
                            </li>
                          ))}
                      </ul>
                    </section>
                  </div>
                </div>
              )}

              {/* ORDERS (includes Mark Served & Bill/Payment modal) */}
              {activeTab === 'orders' && (
                <section className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="Search order #, table, customer..."
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
                      />
                    </div>
                    <select
                      value={orderStatusFilter}
                      onChange={(e) => setOrderStatusFilter(e.target.value)}
                      className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                    >
                      {['All', 'Pending', 'Preparing', 'Ready', 'Served', 'Completed'].map((st) => (
                        <option key={st} value={st}>{st === 'All' ? 'All Statuses' : st}</option>
                      ))}
                    </select>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="px-4 py-3">Order</th>
                          <th className="px-3 py-3">Table</th>
                          <th className="px-3 py-3">Customer</th>
                          <th className="px-3 py-3">Items</th>
                          <th className="px-3 py-3">Status</th>
                          <th className="px-3 py-3">Payment</th>
                          <th className="px-3 py-3 text-right">Total</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredOrders.map((o) => {
                          const isExpanded = Boolean(expandedOrderIds[o._id]);
                          const hasUnserved = (o.items || []).some((i) => (i.status || 'New') !== 'Served');
                          return (
                            <Fragment key={o._id}>
                              <tr className="hover:bg-slate-50">
                                <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => toggleOrderExpanded(o._id)}
                                    className="inline-flex items-center gap-1.5 hover:text-[#14532D]"
                                    aria-expanded={isExpanded}
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                    )}
                                    {o.orderNumber}
                                  </button>
                                </td>
                                <td className="px-3 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                                  T-{String(o.tableNumber).padStart(2, '0')}
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-800 whitespace-nowrap">
                                  {o.customerDetails?.name}
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => toggleOrderExpanded(o._id)}
                                    className="font-mono underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
                                  >
                                    {o.items.reduce((sum, i) => sum + i.quantity, 0)} ({o.items.length} dish{o.items.length === 1 ? '' : 'es'})
                                  </button>
                                </td>
                                <td className="px-3 py-3 text-xs">
                                  <StatusText status={o.status} />
                                </td>
                                <td className="px-3 py-3 text-xs whitespace-nowrap">
                                  <StatusText status={o.paymentStatus} />
                                  {o.paymentTiming === 'before_serving' && (
                                    <span className="ml-1 text-[11px] text-slate-400">· Pre</span>
                                  )}
                                </td>
                                <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatINR(o.total)}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    {o.status === 'Ready' && hasUnserved && (
                                      <button
                                        type="button"
                                        disabled={busyOrderId === o._id}
                                        onClick={() => handleUpdateOrderStatus(o, 'Served')}
                                        className="rounded-md bg-[#14532D] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50"
                                      >
                                        Serve All
                                      </button>
                                    )}
                                    {o.status === 'Served' && o.paymentStatus === 'Paid' && (
                                      <button
                                        type="button"
                                        disabled={busyOrderId === o._id}
                                        onClick={() => handleUpdateOrderStatus(o, 'Completed')}
                                        className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                                      >
                                        Complete
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setBillModalOrderId(o._id)}
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                                    >
                                      {o.paymentStatus === 'Paid' ? 'Bill' : 'Bill / Pay'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr key={`${o._id}-dishes`} className="bg-slate-50/80">
                                  <td colSpan={8} className="px-6 py-3">
                                    <ul className="divide-y divide-slate-200/80">
                                      {(o.items || []).map((item) => {
                                        const dishStatus = item.status || 'New';
                                        const isDishBusy = busyDishKey === `${o._id}:${item._id}`;
                                        return (
                                          <li
                                            key={item._id}
                                            className="flex flex-wrap items-center justify-between gap-3 py-2 text-xs"
                                          >
                                            <div className="min-w-0">
                                              <span className="font-mono font-semibold text-slate-700 mr-2">
                                                {item.quantity}×
                                              </span>
                                              <span className="font-medium text-slate-900">{item.name}</span>
                                              {item.specialInstructions && (
                                                <span className="ml-2 text-amber-700">
                                                  (Note: {item.specialInstructions})
                                                </span>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-3 shrink-0">
                                              <StatusText status={dishStatus} />
                                              {dishStatus !== 'Served' && (
                                                <button
                                                  type="button"
                                                  disabled={isDishBusy}
                                                  onClick={() => handleUpdateDishStatus(o._id, item, 'Served')}
                                                  className="rounded-md bg-[#14532D] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#166534] disabled:opacity-50"
                                                >
                                                  {isDishBusy ? 'Updating...' : 'Mark Served'}
                                                </button>
                                              )}
                                            </div>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* KITCHEN STATUS & ACTIVITY */}
              {activeTab === 'kitchen' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {[
                      { title: 'Order Received', statuses: ['Pending'] },
                      { title: 'Preparing', statuses: ['Preparing'] },
                      { title: 'Ready to Serve', statuses: ['Ready'] },
                    ].map((col) => {
                      const items = overview.orders.filter((o) => col.statuses.includes(o.status));
                      return (
                        <div key={col.title} className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                            <h2 className="font-display text-sm font-semibold text-slate-900">{col.title}</h2>
                            <span className="font-mono text-xs text-slate-500">{items.length}</span>
                          </div>
                          {items.length === 0 ? (
                            <p className="py-8 text-center text-xs text-slate-400">No orders</p>
                          ) : (
                            <ul className="divide-y divide-slate-100">
                              {items.map((o) => (
                                <li key={o._id} className="py-3 flex items-center justify-between gap-2 text-xs">
                                  <div>
                                    <p className="font-mono font-semibold text-slate-900">
                                      {o.orderNumber} · T-{String(o.tableNumber).padStart(2, '0')}
                                    </p>
                                    <p className="text-slate-500">{o.items.reduce((s, i) => s + i.quantity, 0)} items</p>
                                  </div>
                                  {o.status === 'Ready' && (
                                    <button
                                      type="button"
                                      disabled={busyOrderId === o._id}
                                      onClick={() => handleUpdateOrderStatus(o, 'Served')}
                                      className="rounded-md bg-[#14532D] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534]"
                                    >
                                      Mark Served
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <div className="border-b border-slate-200 px-5 py-4">
                      <h2 className="font-display text-sm font-semibold text-slate-900">Kitchen Activity Log</h2>
                    </div>
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="px-5 py-3">Order</th>
                          <th className="px-3 py-3">Table</th>
                          <th className="px-3 py-3">Status</th>
                          <th className="px-3 py-3">Action</th>
                          <th className="px-5 py-3 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.kitchenActivity.map((act) => (
                          <tr key={act.id}>
                            <td className="px-5 py-3 font-mono text-xs font-semibold tabular-nums">{act.orderNumber}</td>
                            <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums">
                              T-{String(act.tableNumber).padStart(2, '0')}
                            </td>
                            <td className="px-3 py-3 text-xs"><StatusText status={act.status} /></td>
                            <td className="px-3 py-3 text-xs text-slate-700">{act.note}</td>
                            <td className="px-5 py-3 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                              {formatDateTime(act.timestamp)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </div>
              )}

              {/* TABLES & DYNAMIC QR CODE GENERATOR */}
              {activeTab === 'tables' && (
                <section className="space-y-5">
                  <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Tables & QR Code Manager ({overview.tables.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Every table gets a unique, scannable QR code linked securely to its table number.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print All QRs
                      </button>
                      <button
                        type="button"
                        onClick={openAddTableModal}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Table
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {overview.tables.map((t) => {
                      const qr = tableQRCodes[t.tableNumber];
                      return (
                        <article
                          key={t._id}
                          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 print:break-inside-avoid"
                        >
                          <div>
                            <div className="flex items-start justify-between">
                              <div>
                                <h3 className="font-display text-lg font-bold text-slate-900 tabular-nums">
                                  Table {String(t.tableNumber).padStart(2, '0')}
                                </h3>
                                <p className="text-xs text-slate-500">
                                  {t.section} · {t.capacity} seats
                                </p>
                              </div>
                              <StatusText status={t.status} className="text-xs no-print" />
                            </div>

                            {/* Inline real scannable PNG QR code */}
                            <div className="mt-4 flex flex-col items-center rounded-lg border border-slate-100 bg-slate-50 p-3">
                              {qr?.dataUrl ? (
                                <img
                                  src={qr.dataUrl}
                                  alt={`QR code for Table ${t.tableNumber}`}
                                  className="h-36 w-36 rounded bg-white p-1.5 border border-slate-200"
                                />
                              ) : loadingQRCodes ? (
                                <div className="h-36 w-36 animate-pulse rounded bg-slate-200" />
                              ) : (
                                <button
                                  type="button"
                                  onClick={loadTableQRCodes}
                                  className="flex h-36 w-36 flex-col items-center justify-center gap-1 rounded border border-dashed border-slate-300 text-xs text-slate-500 hover:bg-white"
                                >
                                  <QrCode className="h-6 w-6" />
                                  Load QR
                                </button>
                              )}
                              {qr?.qrPath && (
                                <p className="mt-2 max-w-full truncate font-mono text-[10px] text-slate-500" title={qr.qrPath}>
                                  /?role=customer&table={t.tableNumber}
                                </p>
                              )}
                            </div>

                            {t.status === 'Occupied' && (
                              <p className="no-print mt-3 text-xs text-slate-700">
                                {t.customerDetails?.name} · {t.customerDetails?.guests} guests
                              </p>
                            )}
                            {t.currentOrder && (
                              <p className="no-print mt-1 font-mono text-xs text-slate-500 tabular-nums">
                                {t.currentOrder.orderNumber} · {t.currentOrder.status}
                              </p>
                            )}
                          </div>

                          <div className="no-print mt-4 space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                disabled={!qr?.dataUrl}
                                onClick={() => handleDownloadQR(qr)}
                                className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Download className="h-3.5 w-3.5" />
                                PNG
                              </button>
                              <button
                                type="button"
                                onClick={() => setQrTableNum(t.tableNumber)}
                                className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                Print / Open
                              </button>
                            </div>
                            <div className="flex gap-2">
                              {t.status !== 'Available' && (
                                <button
                                  type="button"
                                  disabled={busyTableId === t._id}
                                  onClick={() => handleTableStatus(t, 'Available')}
                                  className="inline-flex min-h-[34px] flex-1 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                >
                                  Release
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyTableId === t._id}
                                onClick={() => handleDeleteTable(t)}
                                aria-label={`Delete Table ${t.tableNumber}`}
                                className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* MENU MANAGEMENT */}
              {activeTab === 'menu' && (
                <section className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-1 flex-wrap gap-2">
                      <div className="relative flex-1 min-w-[200px] max-w-xs">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="search"
                          value={menuSearch}
                          onChange={(e) => setMenuSearch(e.target.value)}
                          placeholder="Search menu items..."
                          className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
                        />
                      </div>
                      <select
                        value={menuCategoryFilter}
                        onChange={(e) => setMenuCategoryFilter(e.target.value)}
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
                      >
                        <option value="All">All Categories ({overview.menuItems.length})</option>
                        {MENU_CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={openNewDishModal}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Dish
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="px-4 py-3">Dish</th>
                          <th className="px-3 py-3">Category</th>
                          <th className="px-3 py-3">Type</th>
                          <th className="px-3 py-3 text-right">Price</th>
                          <th className="px-3 py-3">Availability</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredMenu.map((dish) => (
                          <tr key={dish._id} className="hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <p className="text-xs font-semibold text-slate-900">{dish.name}</p>
                              <p className="text-[11px] text-slate-500 font-mono">{dish.itemCode}</p>
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">{dish.category}</td>
                            <td className="px-3 py-3 text-xs"><DietMark type={dish.type} /></td>
                            <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                              {formatINR(dish.price)}
                            </td>
                            <td className="px-3 py-3 text-xs">
                              <button
                                type="button"
                                onClick={() => handleToggleAvailability(dish)}
                                className={`font-medium ${
                                  dish.isAvailable ? 'text-[#15803D]' : 'text-slate-400'
                                }`}
                              >
                                {dish.isAvailable ? 'Available' : 'Hidden'}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditDishModal(dish)}
                                  aria-label={`Edit ${dish.name}`}
                                  className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDish(dish)}
                                  aria-label={`Delete ${dish.name}`}
                                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* TRANSACTIONS */}
              {activeTab === 'payments' && (
                <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-4">
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      All Payment Transactions
                    </h2>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Admin-only record · {formatINR(s.revenueCollected)} across {s.paidCount} paid transactions
                    </p>
                  </div>
                  {overview.payments.length === 0 ? (
                    <p className="px-6 py-10 text-center text-sm text-slate-500">No transactions yet.</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <th className="px-5 py-3">Bill</th>
                          <th className="px-3 py-3">Order</th>
                          <th className="px-3 py-3">Customer</th>
                          <th className="px-3 py-3">Method</th>
                          <th className="px-3 py-3">Timing</th>
                          <th className="px-3 py-3">Reference</th>
                          <th className="px-3 py-3 text-right">Amount</th>
                          <th className="px-5 py-3 text-right">Paid At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.payments.map((p) => (
                          <tr key={p._id} className="hover:bg-slate-50">
                            <td className="px-5 py-3 font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                              {p.billNumber}
                            </td>
                            <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                              {p.orderNumber} · T-{String(p.tableNumber).padStart(2, '0')}
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-800 whitespace-nowrap">{p.customerName}</td>
                            <td className="px-3 py-3 text-xs font-medium text-slate-900">{p.method}</td>
                            <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                              {p.paymentTiming === 'before_serving' ? 'Before serving' : 'After serving'}
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-500 truncate max-w-[180px]">
                              {p.referenceNote || '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatINR(p.amount)}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                              {formatDateTime(p.paidAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              )}

              {/* REPORTS */}
              {activeTab === 'reports' && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                    <h2 className="font-display text-sm font-semibold text-slate-900">Revenue by Category</h2>
                    {overview.reports?.categoryRevenue?.length ? (
                      <ul className="space-y-3">
                        {overview.reports.categoryRevenue.map((row) => {
                          const maxRev = overview.reports.categoryRevenue[0]?.revenue || 1;
                          const pct = Math.round((row.revenue / maxRev) * 100);
                          return (
                            <li key={row.category} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-medium text-slate-700">{row.category}</span>
                                <span className="font-mono text-slate-900 tabular-nums">{formatINR(row.revenue)}</span>
                              </div>
                              <div className="h-2 rounded-full bg-slate-100">
                                <div className="h-2 rounded-full bg-[#14532D]" style={{ width: `${pct}%` }} />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No sales data yet.</p>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                    <h2 className="font-display text-sm font-semibold text-slate-900">Top Selling Dishes</h2>
                    {overview.reports?.topItems?.length ? (
                      <ul className="divide-y divide-slate-100">
                        {overview.reports.topItems.map((item) => (
                          <li key={item.name} className="flex items-center justify-between py-2.5 text-xs">
                            <div>
                              <p className="font-medium text-slate-900">{item.name}</p>
                              <p className="text-slate-500">{item.category}</p>
                            </div>
                            <div className="text-right font-mono tabular-nums">
                              <p className="font-semibold text-slate-900">{item.qty} sold</p>
                              <p className="text-slate-500">{formatINR(item.revenue)}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No order data yet.</p>
                    )}
                  </section>
                </div>
              )}

              {/* SETTINGS */}
              {activeTab === 'settings' && settingsForm && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <form
                    onSubmit={handleSaveSettings}
                    className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                  >
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Restaurant & Billing Settings
                    </h2>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700">Restaurant Name</label>
                        <input
                          type="text"
                          required
                          value={settingsForm.restaurantName}
                          onChange={(e) => setSettingsForm({ ...settingsForm, restaurantName: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700">Address</label>
                        <input
                          type="text"
                          value={settingsForm.address}
                          onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Phone</label>
                        <input
                          type="text"
                          value={settingsForm.phone}
                          onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">GSTIN</label>
                        <input
                          type="text"
                          value={settingsForm.gstin}
                          onChange={(e) => setSettingsForm({ ...settingsForm, gstin: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Merchant UPI ID</label>
                        <input
                          type="text"
                          placeholder="dineflow@icici"
                          value={settingsForm.upiId}
                          onChange={(e) => setSettingsForm({ ...settingsForm, upiId: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">GST Tax Rate (0–0.28)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="0.28"
                          value={settingsForm.taxRate}
                          onChange={(e) => setSettingsForm({ ...settingsForm, taxRate: e.target.value })}
                          className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-6 pt-2">
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsForm.allowPrepay)}
                          onChange={(e) => setSettingsForm({ ...settingsForm, allowPrepay: e.target.checked })}
                        />
                        Allow pay before serving
                      </label>
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsForm.allowPostpay)}
                          onChange={(e) => setSettingsForm({ ...settingsForm, allowPostpay: e.target.checked })}
                        />
                        Allow pay after serving
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="min-h-[42px] rounded-lg bg-slate-900 px-5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {savingSettings ? 'Saving...' : 'Save Settings'}
                    </button>
                  </form>

                  <form
                    onSubmit={handleSaveKitchenPasscode}
                    className="lg:col-span-5 h-fit rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <Lock className="h-4 w-4 text-slate-700" />
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Kitchen Dashboard Passcode
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500">
                      Set or rotate the passcode kitchen staff use to sign in to the Kitchen Display.
                    </p>
                    <input
                      type="password"
                      minLength={6}
                      required
                      value={newKitchenPasscode}
                      onChange={(e) => setNewKitchenPasscode(e.target.value)}
                      placeholder="New passcode (6+ characters)"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={savingKitchenPass}
                      className="min-h-[40px] rounded-lg bg-[#14532D] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-60"
                    >
                      {savingKitchenPass ? 'Updating...' : 'Update Kitchen Passcode'}
                    </button>
                  </form>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Order Bill & Record Payment Modal */}
      {billModalOrderId && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {billModalData ? `Bill ${billModalData.billNumber}` : 'Loading Bill...'}
              </h3>
              <button type="button" onClick={() => setBillModalOrderId('')} className="rounded p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            {billModalData && (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-slate-600">
                  {billModalData.orderNumber} · Table {String(billModalData.tableNumber).padStart(2, '0')} · {billModalData.customerName}
                </p>
                <ul className="divide-y divide-slate-100 border-y border-slate-200 py-2 text-xs">
                  {billModalData.items.map((item) => {
                    const dishStatus = item.status || 'New';
                    const isDishBusy = busyDishKey === `${billModalData.orderId}:${item._id}`;
                    return (
                      <li key={item._id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">
                            {item.quantity}× {item.name}
                          </p>
                          <div className="mt-0.5 flex items-center gap-2">
                            <StatusText status={dishStatus} className="text-[11px]" />
                            {dishStatus !== 'Served' && (
                              <button
                                type="button"
                                disabled={isDishBusy}
                                onClick={() => handleUpdateDishStatus(billModalData.orderId, item, 'Served')}
                                className="rounded bg-[#14532D] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#166534] disabled:opacity-50"
                              >
                                {isDishBusy ? '...' : 'Mark Served'}
                              </button>
                            )}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums shrink-0">{formatINR(item.itemTotal)}</span>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex justify-between text-sm font-bold">
                  <span>Total (incl. GST)</span>
                  <span className="font-mono tabular-nums">{formatINR(billModalData.total)}</span>
                </div>

                {billModalData.paymentStatus === 'Paid' ? (
                  <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                    <CheckCircle2 className="h-4 w-4" />
                    Paid via {billModalData.payment?.method} · {formatDateTime(billModalData.payment?.paidAt)}
                  </p>
                ) : (
                  <form onSubmit={handleRecordPayment} className="space-y-3 pt-2">
                    <div className="grid grid-cols-3 gap-2">
                      {['Cash', 'Card', 'UPI'].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setAdminPayMethod(m)}
                          className={`min-h-[38px] rounded-lg border text-xs font-medium ${
                            adminPayMethod === m
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="Reference note (optional)"
                      value={adminPayNote}
                      onChange={(e) => setAdminPayNote(e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={recordingPay}
                      className="min-h-[42px] w-full rounded-lg bg-[#14532D] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-60"
                    >
                      {recordingPay ? 'Recording...' : `Record ${adminPayMethod} Payment (${formatINR(billModalData.total)})`}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Menu Dish Modal */}
      {menuFormOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveDish} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editingDish ? 'Edit Dish' : 'Add Menu Dish'}
              </h3>
              <button type="button" onClick={() => setMenuFormOpen(false)} className="rounded p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Name</label>
              <input
                type="text"
                required
                value={dishForm.name}
                onChange={(e) => setDishForm({ ...dishForm, name: e.target.value })}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Category</label>
                <select
                  value={dishForm.category}
                  onChange={(e) => setDishForm({ ...dishForm, category: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                >
                  {MENU_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Type</label>
                <select
                  value={dishForm.type}
                  onChange={(e) => setDishForm({ ...dishForm, type: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-2.5 text-xs"
                >
                  <option value="Veg">Veg</option>
                  <option value="Non-Veg">Non-Veg</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Price (₹)</label>
              <input
                type="number"
                required
                min="1"
                value={dishForm.price}
                onChange={(e) => setDishForm({ ...dishForm, price: e.target.value })}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Description</label>
              <textarea
                rows={2}
                value={dishForm.description}
                onChange={(e) => setDishForm({ ...dishForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={dishForm.isAvailable}
                onChange={(e) => setDishForm({ ...dishForm, isAvailable: e.target.checked })}
              />
              Available on customer menu
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMenuFormOpen(false)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-4 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDish}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {savingDish ? 'Saving...' : editingDish ? 'Save Changes' : 'Add Dish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Table Modal */}
      {addTableOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateTable} className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Add Restaurant Table</h3>
              <button
                type="button"
                onClick={() => setAddTableOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Table Number</label>
                <input
                  type="number"
                  required
                  min="1"
                  max="100"
                  value={newTableForm.tableNumber}
                  onChange={(e) => setNewTableForm({ ...newTableForm, tableNumber: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Seats</label>
                <input
                  type="number"
                  required
                  min="1"
                  max="20"
                  value={newTableForm.capacity}
                  onChange={(e) => setNewTableForm({ ...newTableForm, capacity: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Section</label>
              <input
                type="text"
                placeholder="e.g., Main Hall, Window, Patio"
                value={newTableForm.section}
                onChange={(e) => setNewTableForm({ ...newTableForm, section: e.target.value })}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Label (optional)</label>
              <input
                type="text"
                placeholder="e.g., Table 13"
                value={newTableForm.label}
                onChange={(e) => setNewTableForm({ ...newTableForm, label: e.target.value })}
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddTableOpen(false)}
                className="min-h-[38px] rounded-lg border border-slate-300 px-4 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTable}
                className="min-h-[38px] rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {savingTable ? 'Adding...' : 'Create & Generate QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      <TableQRModal
        tableNumber={qrTableNum}
        onClose={() => setQrTableNum(null)}
        onOpenCustomer={(tbl, tok) => onOpenCustomerTable?.(tbl, tok)}
      />
    </div>
  );
}
