import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownUp,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  Globe,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, downloadResumePdf } from '../api/client';
import { createResume, deleteResume, listResumes } from '../api/resumes';
import { ConfirmModal } from '../components/ConfirmModal';
import { useNotifications } from '../context/NotificationContext';
import type { ResumeDTO, ResumeSortBy, SortOrder } from '../types/api';
import { formatDateTimeRu } from '../utils/sanitize';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useNotifications();

  const [resumes, setResumes] = useState<ResumeDTO[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<ResumeSortBy>('updatedAt');
  const [order, setOrder] = useState<SortOrder>('desc');

  const [exportingId, setExportingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResumeDTO | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadResumes = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await listResumes({
        search: debouncedSearch,
        sortBy,
        order,
      });
      setResumes(data.resumes);
      setTotal(data.total);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Не удалось загрузить список резюме');
      }
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, sortBy, order]);

  useEffect(() => {
    void loadResumes();
  }, [loadResumes]);

  const handleDownloadPdf = async (resume: ResumeDTO) => {
    setExportingId(resume.id);
    try {
      await downloadResumePdf(resume.id, resume.title);
    } catch (err) {
      pushToast(
        'ERROR',
        'Ошибка экспорта PDF',
        err instanceof ApiError ? err.message : 'Не удалось скачать PDF',
      );
    } finally {
      setExportingId(null);
    }
  };

  const handleDuplicate = async (resume: ResumeDTO) => {
    setDuplicatingId(resume.id);
    try {
      await createResume({
        title: `${resume.title} (копия)`.slice(0, 200),
        fullName: resume.fullName,
        position: resume.position,
        summary: resume.summary,
        contacts: resume.contacts,
        skills: resume.skills,
        experience: resume.experience,
        education: resume.education,
        projects: resume.projects,
        isPublic: false,
      });
      await loadResumes();
    } catch (err) {
      pushToast(
        'ERROR',
        'Ошибка дублирования',
        err instanceof ApiError ? err.message : 'Не удалось создать копию',
      );
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleCopyPublicLink = async (resumeId: string) => {
    const url = `${window.location.origin}/public/${resumeId}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast('SUCCESS', 'Ссылка скопирована', url);
    } catch {
      pushToast('INFO', 'Публичная ссылка', url);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteResume(deleteTarget.id);
      setDeleteTarget(null);
      await loadResumes();
    } catch (err) {
      pushToast(
        'ERROR',
        'Ошибка удаления',
        err instanceof ApiError ? err.message : 'Не удалось удалить резюме',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-3 py-6 sm:px-6 sm:py-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Мои резюме
            </h1>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {total}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Создавайте, редактируйте, делитесь публичной ссылкой и экспортируйте
            в PDF
          </p>
        </div>

        <Link
          to="/resumes/new"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Создать резюме
        </Link>
      </div>

      {/* Search & Sort Controls */}
      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Поиск по названию, ФИО, должности или навыкам..."
            aria-label="Поиск резюме"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-9 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Очистить поиск"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ResumeSortBy)}
            aria-label="Сортировать по"
            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:flex-none"
          >
            <option value="updatedAt">По дате обновления</option>
            <option value="createdAt">По дате создания</option>
            <option value="title">По названию</option>
            <option value="fullName">По имени (ФИО)</option>
          </select>

          <button
            type="button"
            onClick={() => setOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            title={
              order === 'desc'
                ? 'Сортировка: по убыванию'
                : 'Сортировка: по возрастанию'
            }
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowDownUp className="h-4 w-4 text-slate-500" />
            <span>{order === 'desc' ? 'Убыв.' : 'Возр.'}</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadResumes()}
            className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
          >
            Повторить
          </button>
        </div>
      )}

      {/* Loading State */}
      {isLoading ? (
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="h-5 w-2/3 rounded bg-slate-200" />
              <div className="mt-2 h-4 w-1/2 rounded bg-slate-100" />
              <div className="mt-6 flex gap-2">
                <div className="h-6 w-16 rounded bg-slate-100" />
                <div className="h-6 w-20 rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : resumes.length === 0 ? (
        /* Empty State */
        <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <FileText className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {debouncedSearch
              ? 'Резюме не найдены'
              : 'У вас пока нет ни одного резюме'}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            {debouncedSearch
              ? 'Попробуйте изменить поисковый запрос или сбросить фильтры.'
              : 'Создайте своё первое профессиональное резюме за пару минут, включая автоимпорт из GitHub.'}
          </p>
          {debouncedSearch ? (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="mt-5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Сбросить поиск
            </button>
          ) : (
            <Link
              to="/resumes/new"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Создать первое резюме
            </Link>
          )}
        </div>
      ) : (
        /* Resumes Grid */
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {resumes.map((resume) => {
            const isExporting = exportingId === resume.id;
            const isDuplicating = duplicatingId === resume.id;
            return (
              <div
                key={resume.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-200 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/resumes/${resume.id}`}
                      className="min-w-0 flex-1"
                    >
                      <h2 className="truncate text-base font-bold text-slate-900 transition hover:text-indigo-600">
                        {resume.title}
                      </h2>
                    </Link>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        resume.isPublic
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {resume.isPublic ? (
                        <>
                          <Globe className="h-3 w-3" />
                          Публичное
                        </>
                      ) : (
                        <>
                          <Lock className="h-3 w-3" />
                          Приватное
                        </>
                      )}
                    </span>
                  </div>

                  <p className="mt-1 truncate text-sm font-medium text-slate-700">
                    {resume.fullName}
                  </p>
                  <p className="truncate text-xs text-indigo-600">
                    {resume.position}
                  </p>

                  {resume.skills.length > 0 && (
                    <div className="mt-3.5 flex flex-wrap gap-1.5">
                      {resume.skills.slice(0, 5).map((skill, idx) => (
                        <span
                          key={`${skill}-${idx}`}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                        >
                          {skill}
                        </span>
                      ))}
                      {resume.skills.length > 5 && (
                        <span className="rounded-md bg-slate-50 px-2 py-0.5 text-xs text-slate-500">
                          +{resume.skills.length - 5}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-5 border-t border-slate-100 pt-3.5">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Clock className="h-3.5 w-3.5" />
                    <span>Обновлено: {formatDateTimeRu(resume.updatedAt)}</span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/resumes/${resume.id}`)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Открыть
                    </button>

                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => void handleDownloadPdf(resume)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      {isExporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileDown className="h-3.5 w-3.5 text-sky-600" />
                      )}
                      Скачать PDF
                    </button>

                    <button
                      type="button"
                      disabled={isDuplicating}
                      onClick={() => void handleDuplicate(resume)}
                      title="Дублировать резюме"
                      aria-label="Дублировать резюме"
                      className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      {isDuplicating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {resume.isPublic && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyPublicLink(resume.id)}
                          title="Скопировать публичную ссылку"
                          aria-label="Скопировать публичную ссылку"
                          className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 transition hover:bg-emerald-100"
                        >
                          <Globe className="h-3.5 w-3.5" />
                        </button>
                        <Link
                          to={`/public/${resume.id}`}
                          target="_blank"
                          title="Открыть публичную страницу"
                          aria-label="Открыть публичную страницу"
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(resume)}
                      title="Удалить резюме"
                      aria-label="Удалить резюме"
                      className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Удалить резюме?"
        description={`Вы уверены, что хотите удалить резюме «${deleteTarget?.title ?? ''}»? Это действие нельзя отменить.`}
        isSubmitting={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
};
