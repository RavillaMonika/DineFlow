import { useCallback, useEffect, useState } from 'react';
import {
  ChefHat,
  Clock,
  Flame,
  CheckCircle2,
  StickyNote,
  RefreshCw,
  Volume2,
  VolumeX,
  LogOut,
  ArrowLeft,
} from 'lucide-react';
import {
  dineflowApi,
  formatTime,
  clearRoleToken,
} from '../../api/dineflowApi.js';
import { useRealtimeSocket } from '../../socket/useRealtimeSocket.js';
import DietMark from '../../components/DietMark.jsx';
import StaffAuthGate from '../../components/StaffAuthGate.jsx';

function playKitchenChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Browser autoplay restriction ignored safely
  }
}

function getElapsedMinutes(iso, nowMs) {
  const diff = Math.max(0, nowMs - new Date(iso).getTime());
  return Math.floor(diff / 60000);
}

function upsertOrder(list, order) {
  const exists = list.some((o) => o._id === order._id);
  if (exists) return list.map((o) => (o._id === order._id ? order : o));
  return [...list, order].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function normalizeDishStatus(itemStatus, fallbackOrderStatus = 'Pending') {
  if (['New', 'Preparing', 'Ready', 'Served'].includes(itemStatus)) return itemStatus;
  if (fallbackOrderStatus === 'Preparing') return 'Preparing';
  if (fallbackOrderStatus === 'Ready') return 'Ready';
  if (fallbackOrderStatus === 'Served' || fallbackOrderStatus === 'Completed') return 'Served';
  return 'New';
}

const DISH_BADGE_TEXT = {
  New: 'text-sky-300',
  Preparing: 'text-amber-300',
  Ready: 'text-emerald-300',
  Served: 'text-slate-400',
};

export default function KitchenApp({ onBack, onNotify }) {
  const [authToken, setAuthToken] = useState('');
  const [queue, setQueue] = useState({ pending: [], preparing: [], ready: [], servedTodayCount: 0 });
  const [viewMode, setViewMode] = useState('board'); // 'board' | 'Pending' | 'Preparing' | 'Ready'
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  const loadQueue = useCallback(async () => {
    if (!authToken) return;
    try {
      const data = await dineflowApi.getKitchenOrders();
      setQueue(data);
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        clearRoleToken('kitchen');
        setAuthToken('');
      }
      onNotify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [authToken, onNotify]);

  useEffect(() => {
    if (!authToken) return undefined;
    setLoading(true);
    loadQueue();
    const tick = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(tick);
  }, [authToken, loadQueue]);

  const applyOrderUpdate = useCallback((order) => {
    if (!order) return;
    setQueue((prev) => {
      const pending = prev.pending.filter((o) => o._id !== order._id);
      const preparing = prev.preparing.filter((o) => o._id !== order._id);
      const ready = prev.ready.filter((o) => o._id !== order._id);

      const hasUnserved =
        Array.isArray(order.items) &&
        order.items.some((i) => normalizeDishStatus(i.status, order.status) !== 'Served');

      if (order.status === 'Pending') {
        return { ...prev, pending: upsertOrder(pending, order), preparing, ready };
      }
      if (order.status === 'Preparing') {
        return { ...prev, pending, preparing: upsertOrder(preparing, order), ready };
      }
      if (order.status === 'Ready') {
        return { ...prev, pending, preparing, ready: upsertOrder(ready, order) };
      }
      if (hasUnserved) {
        return { ...prev, pending, preparing: upsertOrder(preparing, order), ready };
      }
      return {
        ...prev,
        pending,
        preparing,
        ready,
        servedTodayCount: prev.servedTodayCount + (order.status === 'Served' ? 1 : 0),
      };
    });
  }, []);

  // Authenticated Socket.IO receiving strictly sanitized kitchen prep events
  const { connected } = useRealtimeSocket({
    token: authToken,
    handlers: {
      onOrderCreated: ({ order }) => {
        if (!order) return;
        applyOrderUpdate(order);
        if (soundEnabled) playKitchenChime();
        onNotify(`New order ${order.orderNumber} for Table ${String(order.tableNumber).padStart(2, '0')}.`);
      },
      onOrderUpdated: ({ order }) => applyOrderUpdate(order),
      onOrderStatusChanged: ({ order }) => applyOrderUpdate(order),
      onReconnect: () => loadQueue(),
    },
  });

  async function handleDishStatusAction(order, item, nextStatus) {
    const key = `${order._id}:${item._id}`;
    setBusyKey(key);
    try {
      const res = await dineflowApi.updateKitchenItemStatus(order._id, item._id, nextStatus);
      applyOrderUpdate(res.order);
      onNotify(`${item.name} (${order.orderNumber}) marked ${nextStatus}.`);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusyKey('');
    }
  }

  async function handleSignOut() {
    try {
      await dineflowApi.logoutStaff('kitchen');
    } catch {
      // ignore
    }
    clearRoleToken('kitchen');
    setAuthToken('');
    setQueue({ pending: [], preparing: [], ready: [], servedTodayCount: 0 });
  }

  if (!authToken) {
    return (
      <StaffAuthGate
        role="kitchen"
        onBack={onBack}
        onAuthenticated={({ token }) => {
          setAuthToken(token);
          onNotify('Signed in to Kitchen Display.');
        }}
      />
    );
  }

  function renderTicket(order) {
    const mins = getElapsedMinutes(order.createdAt, nowMs);
    const isUrgent = order.status !== 'Ready' && mins >= 15;
    const readyOrServedCount = (order.items || []).filter((i) => {
      const st = normalizeDishStatus(i.status, order.status);
      return st === 'Ready' || st === 'Served';
    }).length;

    return (
      <article
        key={order._id}
        className={`flex flex-col rounded-xl border bg-[#1E293B] p-4 ${
          order.status === 'Ready'
            ? 'border-emerald-500/50'
            : isUrgent
            ? 'border-amber-400/70'
            : 'border-slate-700'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-700/80 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-lg font-bold text-white tabular-nums">
                Table {String(order.tableNumber).padStart(2, '0')}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
              {order.orderNumber} · {readyOrServedCount}/{order.items.length} ready
            </p>
          </div>

          <div className="text-right">
            <span
              className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                isUrgent ? 'text-amber-300' : 'text-slate-300'
              }`}
            >
              <Clock className="h-3 w-3" />
              {mins}m
            </span>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              {formatTime(order.createdAt)}
            </p>
          </div>
        </div>

        <ul className="mt-3 flex-1 divide-y divide-slate-700/60">
          {order.items.map((item) => {
            const dishStatus = normalizeDishStatus(item.status, order.status);
            const isItemBusy = busyKey === `${order._id}:${item._id}`;
            return (
              <li key={item._id} className="py-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 text-sm min-w-0">
                    <span className="min-w-[28px] rounded bg-slate-800 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                      {item.quantity}×
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <DietMark type={item.type} showLabel={false} />
                        <span className="font-medium text-white">{item.name}</span>
                      </div>
                      {item.specialInstructions && (
                        <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-300">
                          <StickyNote className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>{item.specialInstructions}</span>
                        </p>
                      )}
                    </div>
                  </div>
                  <span className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${DISH_BADGE_TEXT[dishStatus] || 'text-slate-300'}`}>
                    {dishStatus}
                  </span>
                </div>

                <div className="pl-9">
                  {dishStatus === 'New' && (
                    <button
                      type="button"
                      disabled={isItemBusy}
                      onClick={() => handleDishStatusAction(order, item, 'Preparing')}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-60"
                    >
                      <Flame className="h-3.5 w-3.5" />
                      {isItemBusy ? 'Updating...' : 'Preparing'}
                    </button>
                  )}
                  {dishStatus === 'Preparing' && (
                    <button
                      type="button"
                      disabled={isItemBusy}
                      onClick={() => handleDishStatusAction(order, item, 'Ready')}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isItemBusy ? 'Updating...' : 'Ready'}
                    </button>
                  )}
                  {dishStatus === 'Ready' && (
                    <p className="text-[11px] font-medium text-emerald-300">
                      Ready — awaiting serving
                    </p>
                  )}
                  {dishStatus === 'Served' && (
                    <p className="text-[11px] font-medium text-slate-400">Served</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </article>
    );
  }

  const columns = [
    { key: 'Pending', title: 'New Orders', items: queue.pending, accent: 'text-sky-300' },
    { key: 'Preparing', title: 'Preparing', items: queue.preparing, accent: 'text-amber-300' },
    { key: 'Ready', title: 'Ready', items: queue.ready, accent: 'text-emerald-300' },
  ];

  const activeColumns =
    viewMode === 'board' ? columns : columns.filter((col) => col.key === viewMode);

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0F172A]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </button>
            )}
            <div className="flex items-center gap-2.5">
              <ChefHat className="h-5 w-5 text-amber-400" />
              <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
                DineFlow Kitchen
              </span>
            </div>
          </div>

          <nav aria-label="Kitchen view filters" className="hidden md:flex items-center gap-1 rounded-lg bg-slate-800/80 p-1">
            {[
              { key: 'board', label: 'All Columns' },
              { key: 'Pending', label: `New (${queue.pending.length})` },
              { key: 'Preparing', label: `Preparing (${queue.preparing.length})` },
              { key: 'Ready', label: `Ready (${queue.ready.length})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setViewMode(tab.key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === tab.key
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              aria-label={soundEnabled ? 'Mute new order chime' : 'Enable new order chime'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={loadQueue}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="font-display text-xl font-bold text-white">Live Kitchen Display</h1>
            <p className="mt-0.5 text-xs text-slate-400">
              {connected ? 'Real-time feed connected' : 'Reconnecting'} ·{' '}
              {queue.pending.length + queue.preparing.length + queue.ready.length} active ·{' '}
              {queue.servedTodayCount} served
            </p>
          </div>

          <div className="flex gap-1 overflow-x-auto md:hidden">
            {['board', 'Pending', 'Preparing', 'Ready'].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewMode(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  viewMode === key ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {key === 'board' ? 'All' : key}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-72 animate-pulse rounded-xl bg-slate-800/70" />
            ))}
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 gap-6 ${
              activeColumns.length === 1 ? 'max-w-2xl' : 'lg:grid-cols-3'
            }`}
          >
            {activeColumns.map((col) => (
              <section key={col.key} className="flex flex-col gap-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className={`font-display text-sm font-semibold ${col.accent}`}>
                    {col.title}
                  </h2>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {col.items.length}
                  </span>
                </div>

                {col.items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/50 px-5 py-12 text-center text-xs text-slate-400">
                    No orders in {col.title.toLowerCase()}.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {col.items.map((order) => renderTicket(order))}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
