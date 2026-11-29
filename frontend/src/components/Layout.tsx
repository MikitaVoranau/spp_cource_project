import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FileText, LogOut, Plus, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NotificationBell } from './NotificationBell';
import { ToastContainer } from './ToastContainer';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isEditorPage = location.pathname.startsWith('/resumes/');

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2 text-slate-900 transition hover:opacity-85"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <FileText className="h-4 w-4" />
            </div>
            <span className="truncate text-base font-bold tracking-tight sm:text-lg">
              ResumeBuilder
            </span>
          </Link>

          {isAuthenticated && (
            <div className="flex items-center gap-2 sm:gap-3">
              {!isEditorPage && (
                <Link
                  to="/resumes/new"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-700 sm:px-3.5 sm:py-2 sm:text-sm"
                >
                  <Plus className="h-4 w-4" />
                  <span className="hidden sm:inline">Создать резюме</span>
                  <span className="sm:hidden">Создать</span>
                </Link>
              )}

              <NotificationBell />

              <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 md:flex">
                <UserIcon className="h-3.5 w-3.5 text-slate-400" />
                <span className="max-w-[140px] truncate font-medium">
                  {user?.name || user?.email}
                </span>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Выйти"
                aria-label="Выйти из аккаунта"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-rose-600 sm:px-3"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Выйти</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main>{children}</main>
      <ToastContainer />
    </div>
  );
};
