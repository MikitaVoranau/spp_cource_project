import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  FileDown,
  FileEdit,
  FilePlus2,
  Trash2,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import type { NotificationType } from '../types/api';
import { formatRelativeTimeRu } from '../utils/sanitize';

const TYPE_META: Record<
  NotificationType,
  { color: string; bg: string; Icon: React.FC<{ className?: string }> }
> = {
  CREATE: { color: 'text-emerald-600', bg: 'bg-emerald-50', Icon: FilePlus2 },
  UPDATE: { color: 'text-indigo-600', bg: 'bg-indigo-50', Icon: FileEdit },
  EXPORT_PDF: { color: 'text-sky-600', bg: 'bg-sky-50', Icon: FileDown },
  DELETE: { color: 'text-amber-600', bg: 'bg-amber-50', Icon: Trash2 },
};

export const NotificationBell: React.FC = () => {
  const {
    notifications,
    unreadCount,
    wsStatus,
    markAsRead,
    markAllAsRead,
  } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Уведомления"
        title={
          wsStatus === 'connected'
            ? 'Уведомления (WebSocket подключён)'
            : wsStatus === 'connecting'
              ? 'Подключение WebSocket...'
              : 'Уведомления (оффлайн)'
        }
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
        <span
          className={`absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full ${
            wsStatus === 'connected'
              ? 'bg-emerald-500'
              : wsStatus === 'connecting'
                ? 'bg-amber-400'
                : 'bg-slate-300'
          }`}
        />
      </button>

      {isOpen && (
        <div className="fixed inset-x-3 top-16 z-40 rounded-xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">
                Уведомления
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  wsStatus === 'connected'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsStatus === 'connected' ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {wsStatus === 'connected' ? 'Live' : 'Offline'}
              </span>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllAsRead()}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-600 transition hover:bg-indigo-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Прочитать все
              </button>
            )}
          </div>

          <div className="custom-scrollbar max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">
                Пока нет уведомлений
              </div>
            ) : (
              notifications.map((item) => {
                const meta = TYPE_META[item.type] ?? TYPE_META.UPDATE;
                const { Icon } = meta;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.isRead) {
                        void markAsRead(item.id);
                      }
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                      !item.isRead ? 'bg-indigo-50/40' : 'bg-white'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.bg} ${meta.color}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`break-words text-xs ${
                          !item.isRead
                            ? 'font-semibold text-slate-900'
                            : 'font-normal text-slate-700'
                        }`}
                      >
                        {item.message}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatRelativeTimeRu(item.createdAt)}
                      </p>
                    </div>
                    {!item.isRead && (
                      <span
                        title="Не прочитано"
                        className="mt-2 h-2 w-2 shrink-0 rounded-full bg-indigo-600"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
