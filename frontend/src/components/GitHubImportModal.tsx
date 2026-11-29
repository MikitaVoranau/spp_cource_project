import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Github,
  Loader2,
  MapPin,
  Star,
  X,
} from 'lucide-react';
import { ApiError } from '../api/client';
import { fetchGitHubProfileData } from '../api/integrations';
import type { GitHubImportResponse, ProjectItem } from '../types/api';

export interface GitHubImportSelection {
  skills: string[];
  projects: ProjectItem[];
  githubUrl: string;
  fullName?: string;
  bio?: string;
  location?: string;
  website?: string;
}

interface GitHubImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (selection: GitHubImportSelection) => void;
}

export const GitHubImportModal: React.FC<GitHubImportModalProps> = ({
  isOpen,
  onClose,
  onApply,
}) => {
  const [username, setUsername] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<GitHubImportResponse | null>(null);
  const [selectedSkills, setSelectedSkills] = useState<Set<string>>(new Set());
  const [selectedProjects, setSelectedProjects] = useState<Set<number>>(
    new Set(),
  );
  const [importProfileFields, setImportProfileFields] = useState(true);

  if (!isOpen) return null;

  const handleFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = username.trim().replace(/^@/, '');
    if (!cleaned) {
      setErrorMessage('Введите имя пользователя GitHub');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setResult(null);

    try {
      const data = await fetchGitHubProfileData(cleaned);
      setResult(data);
      setSelectedSkills(new Set(data.skills));
      setSelectedProjects(new Set(data.projects.map((_, idx) => idx)));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 404) {
          setErrorMessage(`Пользователь GitHub «${cleaned}» не найден.`);
        } else if (err.status === 429) {
          setErrorMessage(
            'Превышен лимит запросов к GitHub API. Попробуйте чуть позже.',
          );
        } else if (err.status === 502) {
          setErrorMessage(
            'Не удалось связаться с GitHub API. Проверьте подключение и повторите попытку.',
          );
        } else {
          setErrorMessage(err.message);
        }
      } else {
        setErrorMessage('Не удалось выполнить импорт из GitHub.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) => {
      const next = new Set(prev);
      if (next.has(skill)) next.delete(skill);
      else next.add(skill);
      return next;
    });
  };

  const toggleProject = (index: number) => {
    setSelectedProjects((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleApply = () => {
    if (!result) return;
    const skills = result.skills.filter((s) => selectedSkills.has(s));
    const projects = result.projects.filter((_, idx) =>
      selectedProjects.has(idx),
    );

    onApply({
      skills,
      projects,
      githubUrl: result.profile.profileUrl,
      fullName: importProfileFields
        ? result.profile.fullName ?? undefined
        : undefined,
      bio: importProfileFields ? result.profile.bio ?? undefined : undefined,
      location: importProfileFields
        ? result.profile.location ?? undefined
        : undefined,
      website: importProfileFields
        ? result.profile.blog ?? undefined
        : undefined,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Github className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Импорт из GitHub
              </h2>
              <p className="text-xs text-slate-500">
                Автозаполнение навыков, проектов и контактов
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="custom-scrollbar flex-1 overflow-y-auto p-5">
          <form onSubmit={handleFetch} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">
                github.com/
              </span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username (например, torvalds)"
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-24 pr-3 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Поиск...
                </>
              ) : (
                'Загрузить'
              )}
            </button>
          </form>

          {errorMessage && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {result && (
            <div className="mt-5 space-y-5">
              {/* Profile Preview */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
                <img
                  src={result.profile.avatarUrl}
                  alt={result.profile.username}
                  className="h-14 w-14 shrink-0 rounded-full border border-slate-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {result.profile.fullName || result.profile.username}
                    </h3>
                    <a
                      href={result.profile.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                    >
                      @{result.profile.username}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  {result.profile.bio && (
                    <p className="mt-1 text-xs text-slate-600">
                      {result.profile.bio}
                    </p>
                  )}
                  {result.profile.location && (
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" />
                      {result.profile.location}
                    </p>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 sm:text-sm">
                <input
                  type="checkbox"
                  checked={importProfileFields}
                  onChange={(e) => setImportProfileFields(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Заполнить пустые поля профиля (ФИО, О себе, город, сайт) и ссылку на GitHub
              </label>

              {/* Skills */}
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Найденные навыки ({selectedSkills.size}/{result.skills.length})
                  </h4>
                  {result.skills.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSkills(
                          selectedSkills.size === result.skills.length
                            ? new Set()
                            : new Set(result.skills),
                        )
                      }
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      {selectedSkills.size === result.skills.length
                        ? 'Снять все'
                        : 'Выбрать все'}
                    </button>
                  )}
                </div>
                {result.skills.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Навыки в публичных репозиториях не обнаружены.
                  </p>
                ) : (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {result.skills.map((skill) => {
                      const active = selectedSkills.has(skill);
                      return (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => toggleSkill(skill)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? 'bg-indigo-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                          {skill}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Projects */}
              <div>
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Репозитории ({selectedProjects.size}/{result.projects.length})
                  </h4>
                  {result.projects.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedProjects(
                          selectedProjects.size === result.projects.length
                            ? new Set()
                            : new Set(result.projects.map((_, idx) => idx)),
                        )
                      }
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      {selectedProjects.size === result.projects.length
                        ? 'Снять все'
                        : 'Выбрать все'}
                    </button>
                  )}
                </div>
                {result.projects.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Публичные репозитории не найдены.
                  </p>
                ) : (
                  <div className="mt-2.5 space-y-2">
                    {result.projects.map((proj, idx) => {
                      const checked = selectedProjects.has(idx);
                      return (
                        <label
                          key={`${proj.name}-${idx}`}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                            checked
                              ? 'border-indigo-300 bg-indigo-50/40'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProject(idx)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {proj.name}
                              </span>
                              {typeof proj.stars === 'number' && (
                                <span className="inline-flex items-center gap-1 text-xs text-amber-600">
                                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                                  {proj.stars}
                                </span>
                              )}
                            </div>
                            {proj.description && (
                              <p className="mt-1 text-xs text-slate-600">
                                {proj.description}
                              </p>
                            )}
                            {proj.technologies && proj.technologies.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {proj.technologies.map((tech, tIdx) => (
                                  <span
                                    key={`${tech}-${tIdx}`}
                                    className="rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-600 ring-1 ring-slate-200"
                                  >
                                    {tech}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={handleApply}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Добавить в резюме
          </button>
        </div>
      </div>
    </div>
  );
};
