import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  QrCode,
  Search,
  Plus,
  Minus,
  Trash2,
  StickyNote,
  ShoppingBag,
  Clock,
  Receipt,
  CheckCircle2,
  Banknote,
  CreditCard,
  Smartphone,
  UtensilsCrossed,
  Printer,
  ChefHat,
  Bell,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import {
  dineflowApi,
  formatINR,
  formatTime,
  formatDateTime,
  makeClientRequestId,
  setRoleToken,
  getCustomerTableToken,
  setCustomerTableToken,
} from '../../api/dineflowApi.js';
import { useRealtimeSocket } from '../../socket/useRealtimeSocket.js';
import FoodImage from '../../components/FoodImage.jsx';
import DietMark from '../../components/DietMark.jsx';
import StatusText from '../../components/StatusText.jsx';
import QRScannerModal from '../../components/QRScannerModal.jsx';

const CUSTOMER_STEPS = [
  { key: 'Pending', label: 'Order Received' },
  { key: 'Preparing', label: 'Preparing' },
  { key: 'Ready', label: 'Ready' },
  { key: 'Served', label: 'Served' },
];

const DISH_STATUS_STEPS = ['New', 'Preparing', 'Ready', 'Served'];

const DISH_STATUS_MESSAGES = {
  New: 'Your order has been received.',
  Preparing: 'Your dish is being prepared.',
  Ready: 'Your dish is ready.',
  Served: 'Your dish has been served.',
};

function normalizeDishStatus(itemStatus, fallbackOrderStatus = 'Pending') {
  if (DISH_STATUS_STEPS.includes(itemStatus)) return itemStatus;
  if (fallbackOrderStatus === 'Preparing') return 'Preparing';
  if (fallbackOrderStatus === 'Ready') return 'Ready';
  if (fallbackOrderStatus === 'Served' || fallbackOrderStatus === 'Completed') return 'Served';
  return 'New';
}

function customerStatusLabel(status) {
  if (status === 'Pending' || status === 'New') return 'Order Received';
  if (status === 'Completed') return 'Served';
  return status || 'Order Received';
}

function customerStepIndex(status) {
  if (status === 'Completed') return 3;
  const idx = CUSTOMER_STEPS.findIndex((s) => s.key === status);
  return idx >= 0 ? idx : 0;
}

const QUICK_NOTES = ['Less spicy', 'No onion', 'Extra raita', 'No ice'];
const PAYMENT_METHODS = [
  { key: 'UPI', label: 'UPI QR', icon: Smartphone },
  { key: 'Card', label: 'Card', icon: CreditCard },
  { key: 'Cash', label: 'Cash', icon: Banknote },
];

export default function CustomerApp({
  initialTableNumber = null,
  initialTableToken = '',
  onBackToHome = null,
  onNotify,
}) {
  const [activeTab, setActiveTab] = useState('menu'); // 'menu' | 'track' | 'bill'
  const [publicTables, setPublicTables] = useState([]);
  const [selectedTableNumber, setSelectedTableNumber] = useState(initialTableNumber);
  const [selectedTableToken, setSelectedTableToken] = useState(initialTableToken || '');
  const [sessionToken, setSessionToken] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [sessionTable, setSessionTable] = useState(null);
  const [preferences, setPreferences] = useState({
    restaurantName: 'DineFlow Kitchen & Dining',
    allowPrepay: true,
    allowPostpay: true,
    taxRate: 0.05,
  });
  const [myOrders, setMyOrders] = useState([]);

  const [categories, setCategories] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [dietFilter, setDietFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [guests, setGuests] = useState(2);
  const [cart, setCart] = useState([]);
  const [paymentTiming, setPaymentTiming] = useState('after_serving');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const orderRequestIdRef = useRef(makeClientRequestId('cust-ord'));

  // Billing & server-verified PaymentIntent state
  const [selectedBillOrderId, setSelectedBillOrderId] = useState('');
  const [bill, setBill] = useState(null);
  const [billLoading, setBillLoading] = useState(false);
  const [payMethod, setPayMethod] = useState('UPI');
  const [payRefNote, setPayRefNote] = useState('');
  const [activeIntent, setActiveIntent] = useState(null); // { intent, qrDataUrl, upiId, confirmationToken }
  const [creatingIntent, setCreatingIntent] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [payError, setPayError] = useState('');
  const paymentRequestIdRef = useRef(makeClientRequestId('cust-pay'));

  const refreshMyOrders = useCallback(async () => {
    try {
      const orders = await dineflowApi.getCustomerOrders();
      setMyOrders(orders || []);
      if (orders?.length > 0) {
        setSelectedBillOrderId((prev) => {
          if (prev && orders.some((o) => o._id === prev)) return prev;
          const unpaid = orders.find((o) => o.paymentStatus === 'Pending');
          return unpaid?._id || orders[0]._id;
        });
      }
    } catch {
      // Quietly ignore if session isn't initialized yet
    }
  }, []);

  const establishTableSession = useCallback(
    async (tableNum, tableToken = '') => {
      if (!tableNum) return;
      setSessionError('');
      try {
        const resumeSessionToken = getCustomerTableToken(tableNum);
        const res = await dineflowApi.createCustomerSession({
          tableNumber: tableNum,
          tableToken,
          resumeSessionToken,
        });
        setRoleToken('customer', res.token);
        setCustomerTableToken(tableNum, res.token);
        setSessionToken(res.token);
        setSessionTable(res.table);
        if (res.preferences) {
          setPreferences(res.preferences);
          if (!res.preferences.allowPostpay && res.preferences.allowPrepay) {
            setPaymentTiming('before_serving');
          } else if (!res.preferences.allowPrepay && res.preferences.allowPostpay) {
            setPaymentTiming('after_serving');
          }
        }
        // Always hydrate existing orders directly from the database so returning never resets to New
        const latestOrders = Array.isArray(res.orders) ? res.orders : [];
        setMyOrders(latestOrders);
        if (latestOrders.length > 0) {
          setSelectedBillOrderId((prev) => {
            if (prev && latestOrders.some((o) => o._id === prev)) return prev;
            const unpaid = latestOrders.find((o) => o.paymentStatus === 'Pending');
            return unpaid?._id || latestOrders[0]._id;
          });
        } else {
          setSelectedBillOrderId('');
          setBill(null);
        }
        setActiveIntent(null);
      } catch (err) {
        setSessionToken('');
        setSessionTable(null);
        setMyOrders([]);
        setSessionError(err.message);
        onNotify(err.message, 'error');
      }
    },
    [onNotify]
  );

  // Load shared read-only menu & non-sensitive table list
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [tablesData, catsData, itemsData] = await Promise.all([
          dineflowApi.getPublicTables(),
          dineflowApi.getMenuCategories(),
          dineflowApi.getMenuItems({ availableOnly: true }),
        ]);
        if (!active) return;
        setPublicTables(tablesData);
        setCategories(catsData);
        setMenuItems(itemsData);
      } catch (err) {
        if (active) onNotify(err.message, 'error');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [onNotify]);

  useEffect(() => {
    if (initialTableNumber) {
      setSelectedTableNumber(initialTableNumber);
      setSelectedTableToken(initialTableToken || '');
    }
  }, [initialTableNumber, initialTableToken]);

  useEffect(() => {
    if (selectedTableNumber) {
      establishTableSession(selectedTableNumber, selectedTableToken);
    }
  }, [selectedTableNumber, selectedTableToken, establishTableSession]);

  // Refresh latest statuses from database whenever tab regains focus or My Orders tab opens
  useEffect(() => {
    if (!sessionToken) return undefined;
    const handleFocus = () => refreshMyOrders();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') refreshMyOrders();
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sessionToken, refreshMyOrders]);

  useEffect(() => {
    if (activeTab === 'track' && sessionToken) {
      refreshMyOrders();
    }
  }, [activeTab, sessionToken, refreshMyOrders]);

  // Load customer-owned bill whenever selected order changes
  useEffect(() => {
    if (activeTab !== 'bill' || !selectedBillOrderId || !sessionToken) return undefined;
    let active = true;
    setBillLoading(true);
    setPayError('');
    setActiveIntent(null);
    dineflowApi
      .getCustomerBill(selectedBillOrderId)
      .then((data) => {
        if (active) setBill(data);
      })
      .catch((err) => {
        if (active) setPayError(err.message);
      })
      .finally(() => {
        if (active) setBillLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, selectedBillOrderId, sessionToken]);

  // Authenticated Socket.IO strictly scoped to this customer's own session
  const { connected } = useRealtimeSocket({
    token: sessionToken,
    handlers: {
      onOrderCreated: ({ order }) => {
        if (!order) return;
        setMyOrders((prev) => {
          if (prev.some((o) => o._id === order._id)) return prev;
          return [order, ...prev];
        });
        setSelectedBillOrderId((prev) => prev || order._id);
      },
      onOrderUpdated: ({ order }) => {
        if (!order) return;
        setMyOrders((prev) => prev.map((o) => (o._id === order._id ? order : o)));
      },
      onOrderStatusChanged: ({ order, status, itemName, itemStatus }) => {
        if (!order) return;
        setMyOrders((prev) => {
          const exists = prev.some((o) => o._id === order._id);
          return exists ? prev.map((o) => (o._id === order._id ? order : o)) : [order, ...prev];
        });
        setBill((prev) =>
          prev && prev.orderId === order._id
            ? {
                ...prev,
                orderStatus: order.status,
                items: prev.items.map((bi) => {
                  const updated = order.items?.find((oi) => oi._id === bi._id);
                  return updated ? { ...bi, status: updated.status } : bi;
                }),
              }
            : prev
        );
        if (itemName && itemStatus) {
          onNotify(`${itemName}: ${DISH_STATUS_MESSAGES[itemStatus] || itemStatus}`);
        } else {
          onNotify(`Order ${order.orderNumber} is now ${customerStatusLabel(status)}.`);
        }
      },
      onPaymentRecorded: ({ order, payment }) => {
        if (!order) return;
        setMyOrders((prev) => prev.map((o) => (o._id === order._id ? order : o)));
        setBill((prev) =>
          prev && prev.orderId === order._id
            ? { ...prev, paymentStatus: 'Paid', orderStatus: order.status, payment: payment || prev.payment }
            : prev
        );
        if (payment) {
          setActiveIntent(null);
          onNotify(`Payment confirmed via ${payment.method} for ${order.orderNumber}.`);
        }
      },
      onReconnect: () => {
        refreshMyOrders();
      },
    },
  });

  function handleSelectTable(tableNum, tableToken = '') {
    setSelectedTableNumber(tableNum);
    setSelectedTableToken(tableToken || '');
    setScannerOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.set('role', 'customer');
    url.searchParams.set('table', String(tableNum));
    if (tableToken) {
      url.searchParams.set('t', tableToken);
    } else {
      url.searchParams.delete('t');
    }
    window.history.replaceState({}, '', url.toString());
    onNotify(`Connected to Table ${String(tableNum).padStart(2, '0')}.`);
  }

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false;
      if (dietFilter !== 'All' && item.type !== dietFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.description} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, activeCategory, dietFilter, search]);

  const cartQtyMap = useMemo(() => {
    const m = new Map();
    for (const item of cart) m.set(item._id, item.quantity);
    return m;
  }, [cart]);

  const cartTotals = useMemo(() => {
    const rate = Number.isFinite(Number(preferences.taxRate)) ? Number(preferences.taxRate) : 0.05;
    const subtotal = Math.round((cart.reduce((s, i) => s + i.price * i.quantity, 0) + Number.EPSILON) * 100) / 100;
    const tax = Math.round((subtotal * rate + Number.EPSILON) * 100) / 100;
    const total = Math.round((subtotal + tax + Number.EPSILON) * 100) / 100;
    const count = cart.reduce((s, i) => s + i.quantity, 0);
    return { subtotal, tax, total, count, taxPercent: Math.round(rate * 1000) / 10 };
  }, [cart, preferences.taxRate]);

  function addToCart(dish) {
    if (!dish.isAvailable) return;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i._id === dish._id);
      if (idx === -1) return [...prev, { ...dish, quantity: 1, specialInstructions: '' }];
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: Math.min(99, next[idx].quantity + 1) };
      return next;
    });
  }

  function updateQty(dishId, nextQty) {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((i) => i._id !== dishId));
      return;
    }
    setCart((prev) => prev.map((i) => (i._id === dishId ? { ...i, quantity: Math.min(99, nextQty) } : i)));
  }

  function updateNote(dishId, note) {
    setCart((prev) => prev.map((i) => (i._id === dishId ? { ...i, specialInstructions: note } : i)));
  }

  async function handlePlaceOrder(e) {
    e?.preventDefault?.();
    if (!selectedTableNumber || !sessionToken) {
      setScannerOpen(true);
      onNotify('Scan or select your table QR code first.', 'error');
      return;
    }
    const cleanName = customerName.trim();
    if (cleanName.length < 2) {
      onNotify('Enter your name to place the order.', 'error');
      return;
    }
    if (cart.length === 0) {
      onNotify('Add at least one dish to your order.', 'error');
      return;
    }
    if (submittingOrder) return;

    setSubmittingOrder(true);
    try {
      const res = await dineflowApi.placeCustomerOrder({
        customerName: cleanName,
        guests: Number(guests) || 1,
        paymentTiming,
        clientRequestId: orderRequestIdRef.current,
        items: cart.map((i) => ({
          menuItemId: i._id,
          quantity: i.quantity,
          specialInstructions: (i.specialInstructions || '').trim(),
        })),
      });

      orderRequestIdRef.current = makeClientRequestId('cust-ord');
      paymentRequestIdRef.current = makeClientRequestId('cust-pay');
      setCart([]);
      setMyOrders((prev) => {
        if (prev.some((o) => o._id === res.order._id)) return prev;
        return [res.order, ...prev];
      });
      setSelectedBillOrderId(res.order._id);
      onNotify(res.message);

      setActiveTab(paymentTiming === 'before_serving' ? 'bill' : 'track');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleCreateIntent() {
    if (!bill || bill.paymentStatus === 'Paid' || creatingIntent) return;
    setCreatingIntent(true);
    setPayError('');
    try {
      const timing = ['Pending', 'Preparing', 'Ready'].includes(bill.orderStatus)
        ? 'before_serving'
        : 'after_serving';
      const data = await dineflowApi.createCustomerPaymentIntent({
        orderId: bill.orderId,
        method: payMethod,
        paymentTiming: timing,
      });
      setActiveIntent(data);
    } catch (err) {
      setPayError(err.message);
    } finally {
      setCreatingIntent(false);
    }
  }

  async function handleConfirmIntent(e) {
    e?.preventDefault?.();
    if (!activeIntent?.intent?.intentId || confirmingPayment) return;
    setConfirmingPayment(true);
    setPayError('');
    try {
      const res = await dineflowApi.confirmCustomerPaymentIntent(activeIntent.intent.intentId, {
        confirmationToken: activeIntent.confirmationToken,
        referenceNote: payRefNote.trim(),
        clientRequestId: paymentRequestIdRef.current,
      });
      paymentRequestIdRef.current = makeClientRequestId('cust-pay');
      setPayRefNote('');
      setActiveIntent(null);
      onNotify(res.message);
      await refreshMyOrders();
      const refreshed = await dineflowApi.getCustomerBill(bill.orderId);
      setBill(refreshed);
    } catch (err) {
      setPayError(err.message);
    } finally {
      setConfirmingPayment(false);
    }
  }

  const pendingBillsCount = myOrders.filter((o) => o.paymentStatus === 'Pending').length;

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#18181B]">
      {/* Customer top bar — Back to Home renders ONLY in Demo Mode (never on QR scans) */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            {onBackToHome && (
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D6D3D1] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F5F5F4] whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </button>
            )}
            <span className="font-display text-lg font-bold tracking-tight text-[#18181B] whitespace-nowrap shrink-0 truncate">
              {preferences.restaurantName || 'DineFlow'}
            </span>
          </div>

          <nav aria-label="Customer navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'menu'
                  ? 'border-[#9A3412] text-[#9A3412]'
                  : 'border-transparent text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Menu
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('track')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'track'
                  ? 'border-[#9A3412] text-[#9A3412]'
                  : 'border-transparent text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              My Orders{myOrders.length > 0 ? ` (${myOrders.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bill')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'bill'
                  ? 'border-[#9A3412] text-[#9A3412]'
                  : 'border-transparent text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Bill & Pay{pendingBillsCount > 0 ? ` (${pendingBillsCount})` : ''}
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#9A3412] px-4 py-2 text-xs font-medium text-white hover:bg-[#7C2D12] whitespace-nowrap shrink-0"
          >
            <QrCode className="h-4 w-4" />
            {selectedTableNumber
              ? `Table ${String(selectedTableNumber).padStart(2, '0')}`
              : 'Scan Table QR'}
          </button>
        </div>

        {/* Mobile Tab Strip */}
        <div className="flex border-t border-[#E7E5E4] md:hidden">
          {[
            { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
            { id: 'track', label: `Orders (${myOrders.length})`, icon: Clock },
            { id: 'bill', label: `Bill (${pendingBillsCount})`, icon: Receipt },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-1 min-h-[42px] items-center justify-center gap-1.5 text-xs font-medium ${
                  active ? 'bg-[#FFF7ED] text-[#9A3412]' : 'text-[#57534E]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-8 sm:py-8">
        {/* Table Context Strip */}
        <section className="no-print mb-6 flex flex-col justify-between gap-4 rounded-xl border border-[#E7E5E4] bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs text-[#78716C]">
              Table Dining · {sessionToken ? (connected ? 'Live order updates active' : 'Connecting...') : 'Scan QR to start'}
            </p>
            {selectedTableNumber ? (
              <h1 className="mt-1 font-display text-xl font-bold tracking-tight text-[#18181B]">
                Table {String(selectedTableNumber).padStart(2, '0')}
                {sessionTable?.section ? ` · ${sessionTable.section}` : ''}
              </h1>
            ) : (
              <h1 className="mt-1 font-display text-xl font-bold tracking-tight text-[#18181B]">
                Scan your table QR code to begin ordering
              </h1>
            )}
            <p className="mt-0.5 text-sm text-[#57534E]">
              {selectedTableNumber
                ? `Seats up to ${sessionTable?.capacity || 4} guests · You only see your own orders and bills.`
                : 'Browse our complete menu below, then scan your table QR when ready to order.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedTableNumber && (
              <button
                type="button"
                onClick={() => setActiveTab('track')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D6D3D1] bg-white px-3.5 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F5F5F4] whitespace-nowrap"
              >
                <Bell className="h-3.5 w-3.5" />
                Order Status
              </button>
            )}
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#9A3412]/30 bg-[#FFF7ED] px-3.5 py-2 text-xs font-medium text-[#9A3412] hover:bg-[#FFEDD5] whitespace-nowrap"
            >
              <QrCode className="h-3.5 w-3.5" />
              {selectedTableNumber ? 'Change Table' : 'Scan QR'}
            </button>
          </div>
        </section>

        {/* TAB 1: MENU & ORDERING */}
        {activeTab === 'menu' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-8 space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search soups, paneer, biryani, desserts..."
                    className="min-h-[42px] w-full rounded-lg border border-[#D6D3D1] bg-white pl-9 pr-3 text-sm text-[#18181B] placeholder:text-[#A8A29E]"
                  />
                </div>
                <div className="inline-flex rounded-lg border border-[#E7E5E4] bg-white p-1 self-start sm:self-auto">
                  {['All', 'Veg', 'Non-Veg'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDietFilter(t)}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        dietFilter === t
                          ? 'bg-[#9A3412] text-white'
                          : 'text-[#57534E] hover:text-[#18181B]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-1 overflow-x-auto border-b border-[#E7E5E4] pb-px">
                <button
                  type="button"
                  onClick={() => setActiveCategory('All')}
                  className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeCategory === 'All'
                      ? 'border-[#9A3412] text-[#9A3412]'
                      : 'border-transparent text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  All ({menuItems.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => setActiveCategory(cat.category)}
                    className={`border-b-2 px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeCategory === cat.category
                        ? 'border-[#9A3412] text-[#9A3412]'
                        : 'border-transparent text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    {cat.category} ({cat.count})
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-64 animate-pulse rounded-xl border border-[#E7E5E4] bg-white" />
                  ))}
                </div>
              ) : filteredMenu.length === 0 ? (
                <div className="rounded-xl border border-[#E7E5E4] bg-white px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-[#18181B]">No dishes match your filter</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setActiveCategory('All');
                      setDietFilter('All');
                    }}
                    className="mt-3 min-h-[38px] rounded-lg border border-[#D6D3D1] px-4 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F5F5F4]"
                  >
                    Show all dishes
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {filteredMenu.map((dish) => {
                    const qty = cartQtyMap.get(dish._id) || 0;
                    return (
                      <article
                        key={dish._id}
                        className="flex flex-col overflow-hidden rounded-xl border border-[#E7E5E4] bg-white transition-colors hover:border-[#D6D3D1]"
                      >
                        <FoodImage
                          src={dish.imageUrl}
                          alt={dish.name}
                          category={dish.category}
                          className="aspect-[4/3] w-full"
                        />
                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <div className="flex items-center justify-between gap-2 text-xs text-[#78716C]">
                              <span>{dish.category}</span>
                              <DietMark type={dish.type} />
                            </div>
                            <h2 className="mt-1.5 font-display text-base font-semibold text-[#18181B]">
                              {dish.name}
                            </h2>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                              {dish.description}
                            </p>
                          </div>

                          <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#F5F5F4] pt-3">
                            <span className="font-mono text-base font-semibold text-[#18181B] tabular-nums">
                              {formatINR(dish.price)}
                            </span>

                            {qty === 0 ? (
                              <button
                                type="button"
                                disabled={!dish.isAvailable}
                                onClick={() => addToCart(dish)}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#9A3412] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#7C2D12] disabled:opacity-50 whitespace-nowrap"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add
                              </button>
                            ) : (
                              <div className="inline-flex items-center rounded-lg border border-[#9A3412] bg-[#FFF7ED]">
                                <button
                                  type="button"
                                  onClick={() => updateQty(dish._id, qty - 1)}
                                  aria-label={`Remove one ${dish.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#9A3412] hover:bg-[#FFEDD5]"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-8 text-center font-mono text-xs font-semibold text-[#9A3412] tabular-nums">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateQty(dish._id, qty + 1)}
                                  aria-label={`Add one more ${dish.name}`}
                                  className="flex h-9 w-9 items-center justify-center text-[#9A3412] hover:bg-[#FFEDD5]"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Cart & Checkout */}
            <aside className="lg:col-span-4 rounded-xl border border-[#E7E5E4] bg-white lg:sticky lg:top-24 lg:max-h-[calc(100vh-7.5rem)] flex flex-col">
              <div className="border-b border-[#E7E5E4] px-5 py-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#18181B]">
                    <ShoppingBag className="h-4 w-4 text-[#9A3412]" />
                    Your Order
                  </h2>
                  <span className="font-mono text-xs text-[#78716C] tabular-nums">
                    {cartTotals.count} item{cartTotals.count === 1 ? '' : 's'}
                  </span>
                </div>
                {selectedTableNumber ? (
                  <p className="mt-1 text-xs text-[#57534E]">
                    Serving at Table {String(selectedTableNumber).padStart(2, '0')}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="mt-1 text-xs font-medium text-[#9A3412] underline"
                  >
                    Scan or choose table QR first
                  </button>
                )}
              </div>

              <form onSubmit={handlePlaceOrder} className="flex flex-1 flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
                  <div className="grid grid-cols-3 gap-2.5 border-b border-[#F5F5F4] pb-3">
                    <div className="col-span-2">
                      <label htmlFor="cust-name" className="block text-[11px] font-medium text-[#57534E]">
                        Your Name
                      </label>
                      <input
                        id="cust-name"
                        type="text"
                        required
                        placeholder="e.g., Asha Rao"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-[#D6D3D1] bg-white px-2.5 text-xs text-[#18181B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="cust-guests" className="block text-[11px] font-medium text-[#57534E]">
                        Guests
                      </label>
                      <input
                        id="cust-guests"
                        type="number"
                        min={1}
                        max={sessionTable?.capacity || 20}
                        value={guests}
                        onChange={(e) => setGuests(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-[#D6D3D1] bg-white px-2.5 font-mono text-xs text-[#18181B] tabular-nums"
                      />
                    </div>
                  </div>

                  {cart.length === 0 ? (
                    <div className="py-10 text-center">
                      <p className="text-sm font-medium text-[#292524]">Your tray is empty</p>
                      <p className="mt-1 text-xs text-[#78716C]">
                        Add dishes from the menu and customize special instructions.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-[#F5F5F4]">
                      {cart.map((item) => (
                        <li key={item._id} className="py-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <DietMark type={item.type} showLabel={false} />
                                <p className="truncate text-sm font-medium text-[#18181B]">
                                  {item.name}
                                </p>
                              </div>
                              <p className="mt-0.5 font-mono text-xs text-[#78716C] tabular-nums">
                                {formatINR(item.price)} × {item.quantity} = {formatINR(item.price * item.quantity)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => updateQty(item._id, 0)}
                              aria-label={`Remove ${item.name}`}
                              className="rounded p-1 text-[#A8A29E] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={240}
                              placeholder="Special instructions..."
                              value={item.specialInstructions || ''}
                              onChange={(e) => updateNote(item._id, e.target.value)}
                              className="min-h-[34px] flex-1 rounded-md border border-[#E7E5E4] bg-[#FAFAF8] px-2.5 text-xs text-[#18181B] placeholder:text-[#A8A29E]"
                            />
                            <StickyNote className="h-3.5 w-3.5 text-[#A8A29E] shrink-0" />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {QUICK_NOTES.map((note) => (
                              <button
                                key={note}
                                type="button"
                                onClick={() => {
                                  const curr = (item.specialInstructions || '').trim();
                                  if (curr.toLowerCase().includes(note.toLowerCase())) return;
                                  updateNote(item._id, curr ? `${curr}, ${note}` : note);
                                }}
                                className="rounded border border-[#E7E5E4] px-2 py-0.5 text-[11px] text-[#57534E] hover:border-[#9A3412] hover:text-[#9A3412]"
                              >
                                + {note}
                              </button>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Payment timing choice */}
                  <div className="border-t border-[#F5F5F4] pt-3">
                    <p className="text-[11px] font-medium text-[#57534E]">When would you like to pay?</p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {preferences.allowPostpay && (
                        <button
                          type="button"
                          onClick={() => setPaymentTiming('after_serving')}
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            paymentTiming === 'after_serving'
                              ? 'border-[#9A3412] bg-[#FFF7ED] text-[#9A3412]'
                              : 'border-[#E7E5E4] bg-white text-[#57534E]'
                          }`}
                        >
                          After Serving
                        </button>
                      )}
                      {preferences.allowPrepay && (
                        <button
                          type="button"
                          onClick={() => setPaymentTiming('before_serving')}
                          className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            paymentTiming === 'before_serving'
                              ? 'border-[#9A3412] bg-[#FFF7ED] text-[#9A3412]'
                              : 'border-[#E7E5E4] bg-white text-[#57534E]'
                          }`}
                        >
                          Pay Before Serving
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#E7E5E4] bg-[#FAFAF8] p-5 rounded-b-xl">
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between text-[#57534E]">
                      <dt>Subtotal</dt>
                      <dd className="font-mono tabular-nums">{formatINR(cartTotals.subtotal)}</dd>
                    </div>
                    <div className="flex justify-between text-[#57534E]">
                      <dt>GST ({cartTotals.taxPercent}%)</dt>
                      <dd className="font-mono tabular-nums">{formatINR(cartTotals.tax)}</dd>
                    </div>
                    <div className="flex justify-between border-t border-[#E7E5E4] pt-2 text-sm font-semibold text-[#18181B]">
                      <dt>Total</dt>
                      <dd className="font-mono tabular-nums">{formatINR(cartTotals.total)}</dd>
                    </div>
                  </dl>

                  <button
                    type="submit"
                    disabled={cart.length === 0 || submittingOrder}
                    className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#9A3412] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#7C2D12] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {submittingOrder
                      ? 'Submitting order...'
                      : paymentTiming === 'before_serving'
                      ? `Order & Pay Now · ${formatINR(cartTotals.total)}`
                      : `Place Order · ${formatINR(cartTotals.total)}`}
                  </button>
                </div>
              </form>
            </aside>
          </div>
        )}

        {/* TAB 2: OWN ORDER TRACKING ONLY (INDEPENDENT PER-DISH LIVE STATUS) */}
        {activeTab === 'track' && (
          <section className="space-y-5">
            {sessionError && (
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-5 py-4 text-sm text-[#991B1B]">
                {sessionError}
              </div>
            )}
            {!selectedTableNumber ? (
              <div className="rounded-xl border border-[#E7E5E4] bg-white px-6 py-14 text-center">
                <QrCode className="mx-auto h-7 w-7 text-[#9A3412]" />
                <p className="mt-2 text-sm font-semibold text-[#18181B]">No table scanned yet</p>
                <p className="mt-1 text-xs text-[#78716C]">Scan your table QR code to track your order status.</p>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="mt-4 min-h-[40px] rounded-lg bg-[#9A3412] px-4 py-2 text-xs font-medium text-white hover:bg-[#7C2D12]"
                >
                  Scan Table QR
                </button>
              </div>
            ) : myOrders.length === 0 ? (
              <div className="rounded-xl border border-[#E7E5E4] bg-white px-6 py-14 text-center">
                <ChefHat className="mx-auto h-7 w-7 text-[#A8A29E]" />
                <p className="mt-2 text-sm font-semibold text-[#18181B]">No orders placed yet</p>
                <p className="mt-1 text-xs text-[#78716C]">
                  Once you place an order, live preparation updates appear here automatically.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="mt-4 min-h-[40px] rounded-lg bg-[#9A3412] px-4 py-2 text-xs font-medium text-white hover:bg-[#7C2D12]"
                >
                  Browse Menu
                </button>
              </div>
            ) : (
              myOrders.map((order) => {
                const currentIdx = customerStepIndex(order.status);
                const statusLabel = customerStatusLabel(order.status);
                const servedCount = (order.items || []).filter(
                  (i) => normalizeDishStatus(i.status, order.status) === 'Served'
                ).length;
                return (
                  <article key={order._id} className="rounded-xl border border-[#E7E5E4] bg-white p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F5F5F4] pb-4">
                      <div>
                        <p className="font-mono text-sm font-semibold text-[#18181B] tabular-nums">
                          {order.orderNumber} · Table {String(order.tableNumber).padStart(2, '0')}
                        </p>
                        <p className="mt-0.5 text-xs text-[#78716C]">
                          Placed at {formatTime(order.createdAt)} ·{' '}
                          {order.paymentTiming === 'before_serving' ? 'Pay before serving' : 'Pay after serving'} ·{' '}
                          {servedCount}/{order.items.length} dish{order.items.length === 1 ? '' : 'es'} served
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <StatusText status={order.status} label={statusLabel} />
                        <p className="mt-0.5 text-[#78716C]">
                          Payment: <StatusText status={order.paymentStatus} />
                        </p>
                      </div>
                    </div>

                    {/* Overall 4-Step Order Progress Summary */}
                    <div className="my-5 grid grid-cols-4 gap-2">
                      {CUSTOMER_STEPS.map((step, idx) => {
                        const done = idx <= currentIdx;
                        return (
                          <div key={step.key} className="space-y-1.5">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                done ? 'bg-[#9A3412]' : 'bg-[#E7E5E4]'
                              }`}
                            />
                            <p
                              className={`text-[11px] font-medium truncate ${
                                done ? 'text-[#18181B]' : 'text-[#A8A29E]'
                              }`}
                            >
                              {step.label}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Independent Per-Dish Status List */}
                    <ul className="divide-y divide-[#F5F5F4] border-t border-[#F5F5F4]">
                      {order.items.map((item) => {
                        const dishStatus = normalizeDishStatus(item.status, order.status);
                        const dishStepIdx = DISH_STATUS_STEPS.indexOf(dishStatus);
                        const friendlyMsg =
                          DISH_STATUS_MESSAGES[dishStatus] || 'Your order has been received.';
                        return (
                          <li key={item._id} className="py-3.5 space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-sm">
                                  <DietMark type={item.type} showLabel={false} />
                                  <span className="font-mono text-xs font-semibold text-[#9A3412] tabular-nums">
                                    {item.quantity}×
                                  </span>
                                  <span className="font-medium text-[#18181B]">{item.name}</span>
                                </div>
                                {item.specialInstructions && (
                                  <p className="pl-5 text-xs text-[#B45309]">Note: {item.specialInstructions}</p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <StatusText status={dishStatus} className="text-xs" />
                                <p className="font-mono text-xs text-[#78716C] tabular-nums">
                                  {formatINR(item.itemTotal)}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-col gap-1.5 pl-5 sm:flex-row sm:items-center sm:justify-between">
                              <p className="text-xs font-medium text-[#57534E]">{friendlyMsg}</p>
                              <div className="flex items-center gap-1" aria-label={`${item.name} progress`}>
                                {DISH_STATUS_STEPS.map((st, idx) => (
                                  <span
                                    key={st}
                                    title={st}
                                    className={`h-1.5 w-7 rounded-full transition-colors ${
                                      idx <= dishStepIdx
                                        ? dishStatus === 'Served'
                                          ? 'bg-[#334155]'
                                          : dishStatus === 'Ready'
                                          ? 'bg-[#15803D]'
                                          : dishStatus === 'Preparing'
                                          ? 'bg-[#B45309]'
                                          : 'bg-[#4338CA]'
                                        : 'bg-[#E7E5E4]'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F5F5F4] pt-4">
                      <p className="font-mono text-base font-semibold text-[#18181B] tabular-nums">
                        Total {formatINR(order.total)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBillOrderId(order._id);
                          setActiveTab('bill');
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#18181B] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        {order.paymentStatus === 'Paid' ? 'View Receipt' : 'View Bill & Pay'}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}

        {/* TAB 3: OWN BILLS & TRUSTED SERVER-VERIFIED PAYMENTS */}
        {activeTab === 'bill' && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            <div className="no-print lg:col-span-4 rounded-xl border border-[#E7E5E4] bg-white">
              <div className="border-b border-[#E7E5E4] px-4 py-3.5">
                <h2 className="font-display text-sm font-semibold text-[#18181B]">Your Bills</h2>
                <p className="text-xs text-[#78716C]">Private to this table session</p>
              </div>
              {myOrders.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#78716C]">No bills yet.</p>
              ) : (
                <ul className="divide-y divide-[#F5F5F4]">
                  {myOrders.map((order) => (
                    <li key={order._id}>
                      <button
                        type="button"
                        onClick={() => setSelectedBillOrderId(order._id)}
                        className={`w-full px-4 py-3.5 text-left transition-colors ${
                          selectedBillOrderId === order._id ? 'bg-[#FFF7ED]' : 'hover:bg-[#FAFAF8]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-[#18181B] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <StatusText status={order.paymentStatus} />
                        </div>
                        <div className="mt-1 flex items-center justify-between text-xs text-[#57534E]">
                          <span>{customerStatusLabel(order.status)}</span>
                          <span className="font-mono font-medium text-[#18181B] tabular-nums">
                            {formatINR(order.total)}
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="lg:col-span-8 space-y-6">
              {billLoading ? (
                <div className="h-80 animate-pulse rounded-xl border border-[#E7E5E4] bg-white" />
              ) : !bill ? (
                <div className="rounded-xl border border-[#E7E5E4] bg-white px-6 py-14 text-center text-sm text-[#78716C]">
                  Select one of your orders to view its bill and pay securely.
                </div>
              ) : (
                <>
                  <div className="printable-receipt rounded-xl border border-[#E7E5E4] bg-white p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-dashed border-[#D6D3D1] pb-4">
                      <div>
                        <h3 className="font-display text-lg font-bold text-[#18181B]">
                          {bill.restaurantName}
                        </h3>
                        <p className="text-xs text-[#78716C]">{bill.restaurantAddress}</p>
                        <p className="text-xs text-[#78716C] tabular-nums">
                          GSTIN: {bill.gstin} · Bill #{bill.billNumber}
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <p className="font-mono font-semibold text-[#18181B]">
                          Table {String(bill.tableNumber).padStart(2, '0')} · {bill.orderNumber}
                        </p>
                        <p className="mt-0.5">
                          Status: <StatusText status={bill.orderStatus} label={customerStatusLabel(bill.orderStatus)} />
                        </p>
                        <p className="mt-0.5">
                          Payment: <StatusText status={bill.paymentStatus} />
                        </p>
                      </div>
                    </div>

                    <table className="mt-4 w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#E7E5E4] text-xs font-medium text-[#78716C]">
                          <th className="py-2 pr-3">Item</th>
                          <th className="py-2 px-2 text-center">Qty</th>
                          <th className="py-2 pl-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F5F5F4]">
                        {bill.items.map((item) => (
                          <tr key={item._id}>
                            <td className="py-2.5 pr-3 font-medium text-[#18181B]">
                              {item.name}
                              {item.specialInstructions && (
                                <p className="text-[11px] font-normal text-[#78716C]">
                                  Note: {item.specialInstructions}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono text-xs tabular-nums">
                              {item.quantity}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono text-xs font-medium tabular-nums">
                              {formatINR(item.itemTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <dl className="mt-4 space-y-1.5 border-t border-dashed border-[#D6D3D1] pt-4 text-xs">
                      <div className="flex justify-between text-[#57534E]">
                        <dt>Subtotal</dt>
                        <dd className="font-mono tabular-nums">{formatINR(bill.subtotal)}</dd>
                      </div>
                      <div className="flex justify-between text-[#57534E]">
                        <dt>
                          CGST ({((bill.taxRate || 0.05) * 50).toFixed(2)}%) + SGST ({((bill.taxRate || 0.05) * 50).toFixed(2)}%)
                        </dt>
                        <dd className="font-mono tabular-nums">{formatINR(bill.tax)}</dd>
                      </div>
                      <div className="flex justify-between border-t border-[#E7E5E4] pt-2 text-base font-bold text-[#18181B]">
                        <dt>Total Payable</dt>
                        <dd className="font-mono tabular-nums">{formatINR(bill.total)}</dd>
                      </div>
                    </dl>

                    {bill.paymentStatus === 'Paid' && bill.payment ? (
                      <div className="mt-5 flex items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs text-[#14532D]">
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Paid via <strong>{bill.payment.method}</strong> · {formatDateTime(bill.payment.paidAt)}
                          {bill.payment.paymentTiming === 'before_serving' ? ' (Paid before serving)' : ''}
                        </span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(bill.payment.amount)}
                        </span>
                      </div>
                    ) : null}

                    <div className="no-print mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D6D3D1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F5F5F4]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Print Receipt
                      </button>
                    </div>
                  </div>

                  {bill.paymentStatus !== 'Paid' && (
                    <div className="no-print rounded-xl border border-[#E7E5E4] bg-white p-6 space-y-5">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#18181B]">
                          Pay Securely
                        </h3>
                        <p className="mt-0.5 text-xs text-[#78716C]">
                          {['Pending', 'Preparing', 'Ready'].includes(bill.orderStatus)
                            ? 'Paying before serving — your order stays active in the kitchen until served.'
                            : 'Paying after serving — confirms and closes your bill.'}
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        {PAYMENT_METHODS.map((pm) => {
                          const Icon = pm.icon;
                          const selected = payMethod === pm.key;
                          return (
                            <button
                              key={pm.key}
                              type="button"
                              onClick={() => {
                                setPayMethod(pm.key);
                                setActiveIntent(null);
                                setPayError('');
                              }}
                              className={`flex flex-col items-center gap-1.5 rounded-lg border p-3.5 text-xs font-semibold transition-colors ${
                                selected
                                  ? 'border-[#9A3412] bg-[#FFF7ED] text-[#9A3412]'
                                  : 'border-[#E7E5E4] bg-white text-[#57534E] hover:border-[#D6D3D1]'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                              {pm.label}
                            </button>
                          );
                        })}
                      </div>

                      {!activeIntent ? (
                        <button
                          type="button"
                          disabled={creatingIntent}
                          onClick={handleCreateIntent}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#9A3412] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#7C2D12] disabled:opacity-60"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          {creatingIntent
                            ? 'Preparing payment...'
                            : payMethod === 'UPI'
                            ? `Generate UPI QR · ${formatINR(bill.total)}`
                            : `Proceed to ${payMethod} Payment · ${formatINR(bill.total)}`}
                        </button>
                      ) : (
                        <form onSubmit={handleConfirmIntent} className="space-y-4 rounded-lg border border-[#E7E5E4] bg-[#FAFAF8] p-5">
                          {activeIntent.intent.method === 'UPI' && activeIntent.qrDataUrl && (
                            <div className="flex flex-col items-center text-center">
                              <img
                                src={activeIntent.qrDataUrl}
                                alt="UPI Payment QR Code"
                                className="h-52 w-52 rounded-lg border border-[#E7E5E4] bg-white p-2"
                              />
                              <p className="mt-2 font-mono text-xs font-semibold text-[#18181B]">
                                {activeIntent.upiId} · {formatINR(activeIntent.intent.amount)}
                              </p>
                              <p className="mt-1 text-[11px] text-[#78716C]">
                                Scan with any UPI app, then click Confirm to verify with our server.
                              </p>
                              <a
                                href={activeIntent.intent.upiUri}
                                className="mt-2 text-xs font-medium text-[#9A3412] underline"
                              >
                                Open in UPI App
                              </a>
                            </div>
                          )}

                          {activeIntent.intent.method !== 'UPI' && (
                            <p className="text-xs text-[#57534E]">
                              Verified {activeIntent.intent.method} payment session ready for{' '}
                              <strong className="font-mono">{formatINR(activeIntent.intent.amount)}</strong>.
                            </p>
                          )}

                          <div>
                            <label htmlFor="cust-pay-note" className="block text-xs font-medium text-[#57534E]">
                              Transaction reference (optional)
                            </label>
                            <input
                              id="cust-pay-note"
                              type="text"
                              maxLength={120}
                              placeholder={
                                activeIntent.intent.method === 'UPI'
                                  ? 'e.g., UTR / UPI Ref number'
                                  : 'Optional note'
                              }
                              value={payRefNote}
                              onChange={(e) => setPayRefNote(e.target.value)}
                              className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#D6D3D1] bg-white px-3 text-sm text-[#18181B]"
                            />
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="submit"
                              disabled={confirmingPayment}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#14532D] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#166534] disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {confirmingPayment
                                ? 'Verifying payment...'
                                : `Confirm ${activeIntent.intent.method} Payment`}
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveIntent(null)}
                              className="min-h-[44px] rounded-lg border border-[#D6D3D1] bg-white px-4 py-2.5 text-xs font-medium text-[#57534E] hover:bg-[#F5F5F4]"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}

                      {payError && (
                        <p className="text-xs font-medium text-[#991B1B]">{payError}</p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}
      </main>

      {scannerOpen && (
        <QRScannerModal
          tables={publicTables}
          onScanTable={handleSelectTable}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
