import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

/**
 * Authenticated RBAC Socket.IO hook.
 * Connects ONLY when a valid signed Bearer token is provided.
 * Server automatically assigns role/session room from verified JWT claims.
 */
export function useRealtimeSocket({ token = '', handlers = {} } = {}) {
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState(null);
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (!token) {
      setConnected(false);
      return undefined;
    }

    const socket = io({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      auth: { token },
    });

    const onConnect = () => {
      setConnected(true);
      handlersRef.current.onReconnect?.();
    };

    const onDisconnect = () => {
      setConnected(false);
    };

    const onConnectError = () => {
      setConnected(false);
    };

    const onPresence = (data) => {
      setPresence(data);
      handlersRef.current.onPresence?.(data);
    };

    const onOrderCreated = (payload) => handlersRef.current.onOrderCreated?.(payload);
    const onOrderUpdated = (payload) => handlersRef.current.onOrderUpdated?.(payload);
    const onOrderStatusChanged = (payload) => handlersRef.current.onOrderStatusChanged?.(payload);
    const onPaymentRecorded = (payload) => handlersRef.current.onPaymentRecorded?.(payload);
    const onTableUpdated = (payload) => handlersRef.current.onTableUpdated?.(payload);
    const onMenuUpdated = (payload) => handlersRef.current.onMenuUpdated?.(payload);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('presence:updated', onPresence);
    socket.on('order:created', onOrderCreated);
    socket.on('order:updated', onOrderUpdated);
    socket.on('order:status_changed', onOrderStatusChanged);
    socket.on('payment:recorded', onPaymentRecorded);
    socket.on('table:updated', onTableUpdated);
    socket.on('menu:updated', onMenuUpdated);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('presence:updated', onPresence);
      socket.off('order:created', onOrderCreated);
      socket.off('order:updated', onOrderUpdated);
      socket.off('order:status_changed', onOrderStatusChanged);
      socket.off('payment:recorded', onPaymentRecorded);
      socket.off('table:updated', onTableUpdated);
      socket.off('menu:updated', onMenuUpdated);
      socket.disconnect();
    };
  }, [token]);

  return { connected, presence };
}
