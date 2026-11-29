import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { buildWsUrl } from '../api/client';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';
import type {
  NotificationDTO,
  NotificationType,
  WebSocketNotificationMessage,
} from '../types/api';
import { useAuth } from './AuthContext';

export type ToastVariant = NotificationType | 'INFO' | 'SUCCESS' | 'ERROR';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  message: string;
  createdAt: string;
}

export type WsConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface NotificationContextValue {
  notifications: NotificationDTO[];
  unreadCount: number;
  toasts: ToastItem[];
  wsStatus: WsConnectionStatus;
  isLoadingNotifications: boolean;
  dismissToast: (id: string) => void;
  pushToast: (variant: ToastVariant, title: string, message: string) => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(
  undefined,
);

const NOTIFICATION_TITLES: Record<NotificationType, string> = {
  CREATE: 'Резюме создано',
  UPDATE: 'Резюме обновлено',
  EXPORT_PDF: 'PDF экспортирован',
  DELETE: 'Резюме удалено',
};

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { isAuthenticated, token } = useAuth();
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [isLoadingNotifications, setIsLoadingNotifications] =
    useState<boolean>(false);

  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (variant: ToastVariant, title: string, message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const item: ToastItem = {
        id,
        variant,
        title,
        message,
        createdAt: new Date().toISOString(),
      };
      setToasts((prev) => [item, ...prev].slice(0, 5));

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
      timersRef.current.set(id, timer);
    },
    [],
  );

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    setIsLoadingNotifications(true);
    try {
      const data = await listNotifications(30, false);
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // Silently ignore transient notification fetch errors
    } finally {
      setIsLoadingNotifications(false);
    }
  }, [isAuthenticated]);

  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      const res = await markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? res.notification : n)),
      );
    } catch {
      await refreshNotifications();
    }
  }, [refreshNotifications]);

  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    try {
      await markAllNotificationsRead();
    } catch {
      await refreshNotifications();
    }
  }, [refreshNotifications]);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setNotifications([]);
      setUnreadCount(0);
      setWsStatus('disconnected');
      return;
    }

    void refreshNotifications();

    let isDisposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (isDisposed) return;
      setWsStatus('connecting');

      try {
        socket = new WebSocket(buildWsUrl(token));
      } catch {
        setWsStatus('disconnected');
        return;
      }

      socket.onopen = () => {
        if (isDisposed) return;
        attempt = 0;
        setWsStatus('connected');
      };

      socket.onmessage = (event) => {
        if (isDisposed) return;
        try {
          const parsed = JSON.parse(
            String(event.data),
          ) as Partial<WebSocketNotificationMessage>;
          if (parsed?.event === 'notification' && parsed.data) {
            const notif = parsed.data;
            setNotifications((prev) => {
              if (prev.some((existing) => existing.id === notif.id)) {
                return prev;
              }
              return [notif, ...prev].slice(0, 50);
            });
            if (!notif.isRead) {
              setUnreadCount((prev) => prev + 1);
            }
            pushToast(
              notif.type,
              NOTIFICATION_TITLES[notif.type] ?? 'Уведомление',
              notif.message,
            );
          }
        } catch {
          // Ignore non-JSON or malformed frames
        }
      };

      socket.onclose = (closeEvent) => {
        if (isDisposed) return;
        setWsStatus('disconnected');
        // Do not reconnect if server rejected auth with 4001
        if (closeEvent.code === 4001) return;

        const delayMs = Math.min(10000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      socket.onerror = () => {
        // onclose handles reconnect
      };
    };

    connect();

    return () => {
      isDisposed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
    };
  }, [isAuthenticated, token, pushToast, refreshNotifications]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      toasts,
      wsStatus,
      isLoadingNotifications,
      dismissToast,
      pushToast,
      markAsRead,
      markAllAsRead,
      refreshNotifications,
    }),
    [
      notifications,
      unreadCount,
      toasts,
      wsStatus,
      isLoadingNotifications,
      dismissToast,
      pushToast,
      markAsRead,
      markAllAsRead,
      refreshNotifications,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error(
      'useNotifications must be used within NotificationProvider',
    );
  }
  return ctx;
}
