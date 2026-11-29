import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  FileDown,
  Github,
  Globe,
  Loader2,
  PenLine,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, downloadResumePdf } from '../api/client';
import { createResume, getResumeById, updateResume } from '../api/resumes';
import {
  GitHubImportModal,
  type GitHubImportSelection,
} from '../components/GitHubImportModal';
import { ResumePreview } from '../components/ResumePreview';
import { useNotifications } from '../context/NotificationContext';
import type {
  ContactsData,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  ResumePayload,
} from '../types/api';

type MobileTab = 'editor' | 'preview';

function createInitialFormState(): ResumePayload {
  return {
    title: '',
    fullName: '',
    position: '',
    summary: '',
    contacts: {
      email: '',
      phone: '',
      location: '',
      website: '',
      github: '',
      linkedin: '',
      telegram: '',
    },
    skills: [],
    experience: [],
    education: [],
    projects: [],
    isPublic: false,
  };
}

function makeClientId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const ResumeEditorPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { pushToast } = useNotifications();

  const [form, setForm] = useState<ResumePayload>(createInitialFormState);
  const [skillInput, setSkillInput] = useState('');
  const [projectTechInputs, setProjectTechInputs] = useState<
    Record<number, string>
  >({});

  const [mobileTab, setMobileTab] = useState<MobileTab>('editor');
  const [isLoading, setIsLoading] = useState<boolean>(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [isGitHubModalOpen, setIsGitHubModalOpen] = useState(false);

  useEffect(() => {
    if (isNew || !id) {
      setForm(createInitialFormState());
      setProjectTechInputs({});
      setIsLoading(false);
      setLoadError(null);
      setIsDirty(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await getResumeById(id);
        if (cancelled) return;
        const r = res.resume;
        setForm({
          title: r.title,
          fullName: r.fullName,
          position: r.position,
          summary: r.summary ?? '',
          contacts: {
            email: r.contacts?.email ?? '',
            phone: r.contacts?.phone ?? '',
            location: r.contacts?.location ?? '',
            website: r.contacts?.website ?? '',
            github: r.contacts?.github ?? '',
            linkedin: r.contacts?.linkedin ?? '',
            telegram: r.contacts?.telegram ?? '',
          },
          skills: r.skills ?? [],
          experience: r.experience ?? [],
          education: r.education ?? [],
          projects: r.projects ?? [],
          isPublic: Boolean(r.isPublic),
        });
        const techInputs: Record<number, string> = {};
        (r.projects ?? []).forEach((p, idx) => {
          techInputs[idx] = (p.technologies ?? []).join(', ');
        });
        setProjectTechInputs(techInputs);
        setIsDirty(false);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof ApiError
              ? err.message
              : 'Не удалось загрузить резюме',
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id, isNew]);

  const markDirty = () => {
    setIsDirty(true);
    setJustSaved(false);
    setFormError(null);
  };

  const updateField = <K extends keyof ResumePayload>(
    key: K,
    value: ResumePayload[K],
  ) => {
    markDirty();
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const updateContact = (key: keyof ContactsData, value: string) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      contacts: { ...(prev.contacts ?? {}), [key]: value },
    }));
  };

  // Skills management
  const addSkillsFromInput = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    markDirty();
    setForm((prev) => {
      const existing = prev.skills ?? [];
      const seen = new Set(existing.map((s) => s.toLowerCase()));
      const next = [...existing];
      for (const p of parts) {
        if (!seen.has(p.toLowerCase()) && next.length < 50) {
          seen.add(p.toLowerCase());
          next.push(p.slice(0, 60));
        }
      }
      return { ...prev, skills: next };
    });
    setSkillInput('');
  };

  const removeSkill = (index: number) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      skills: (prev.skills ?? []).filter((_, idx) => idx !== index),
    }));
  };

  // Experience management
  const addExperience = () => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      experience: [
        ...(prev.experience ?? []),
        {
          id: makeClientId('exp'),
          company: '',
          position: '',
          startDate: '',
          endDate: '',
          current: false,
          description: '',
        },
      ],
    }));
  };

  const updateExperienceItem = (
    index: number,
    patch: Partial<ExperienceItem>,
  ) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      experience: (prev.experience ?? []).map((item, idx) =>
        idx === index ? { ...item, ...patch } : item,
      ),
    }));
  };

  const removeExperience = (index: number) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      experience: (prev.experience ?? []).filter((_, idx) => idx !== index),
    }));
  };

  // Education management
  const addEducation = () => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      education: [
        ...(prev.education ?? []),
        {
          id: makeClientId('edu'),
          institution: '',
          degree: '',
          fieldOfStudy: '',
          startDate: '',
          endDate: '',
          description: '',
        },
      ],
    }));
  };

  const updateEducationItem = (
    index: number,
    patch: Partial<EducationItem>,
  ) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      education: (prev.education ?? []).map((item, idx) =>
        idx === index ? { ...item, ...patch } : item,
      ),
    }));
  };

  const removeEducation = (index: number) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      education: (prev.education ?? []).filter((_, idx) => idx !== index),
    }));
  };

  // Projects management
  const addProject = () => {
    markDirty();
    setForm((prev) => {
      const nextProjects = [
        ...(prev.projects ?? []),
        {
          id: makeClientId('proj'),
          name: '',
          url: '',
          description: '',
          technologies: [],
        },
      ];
      return { ...prev, projects: nextProjects };
    });
  };

  const updateProjectItem = (index: number, patch: Partial<ProjectItem>) => {
    markDirty();
    setForm((prev) => ({
      ...prev,
      projects: (prev.projects ?? []).map((item, idx) =>
        idx === index ? { ...item, ...patch } : item,
      ),
    }));
  };

  const removeProject = (index: number) => {
    markDirty();
    setForm((prev) => {
      const filtered = (prev.projects ?? []).filter((_, idx) => idx !== index);
      const nextTechInputs: Record<number, string> = {};
      filtered.forEach((p, idx) => {
        nextTechInputs[idx] = (p.technologies ?? []).join(', ');
      });
      setProjectTechInputs(nextTechInputs);
      return { ...prev, projects: filtered };
    });
  };

  // GitHub Import Apply
  const handleApplyGitHub = (selection: GitHubImportSelection) => {
    markDirty();
    setForm((prev) => {
      const existingSkills = prev.skills ?? [];
      const seenSkills = new Set(existingSkills.map((s) => s.toLowerCase()));
      const mergedSkills = [...existingSkills];
      for (const s of selection.skills) {
        if (!seenSkills.has(s.toLowerCase()) && mergedSkills.length < 50) {
          seenSkills.add(s.toLowerCase());
          mergedSkills.push(s);
        }
      }

      const existingProjects = prev.projects ?? [];
      const seenProjNames = new Set(
        existingProjects.map((p) => p.name.trim().toLowerCase()),
      );
      const mergedProjects = [...existingProjects];
      for (const p of selection.projects) {
        const key = p.name.trim().toLowerCase();
        if (key && !seenProjNames.has(key)) {
          seenProjNames.add(key);
          mergedProjects.push({
            id: makeClientId('gh'),
            name: p.name,
            description: p.description,
            url: p.url,
            technologies: p.technologies ?? [],
            stars: p.stars,
          });
        }
      }

      const techInputs: Record<number, string> = {};
      mergedProjects.forEach((p, idx) => {
        techInputs[idx] = (p.technologies ?? []).join(', ');
      });
      setProjectTechInputs(techInputs);

      const prevContacts = prev.contacts ?? {};
      return {
        ...prev,
        fullName:
          !prev.fullName.trim() && selection.fullName
            ? selection.fullName
            : prev.fullName,
        summary:
          !prev.summary?.trim() && selection.bio
            ? selection.bio
            : prev.summary,
        contacts: {
          ...prevContacts,
          github: prevContacts.github?.trim() || selection.githubUrl,
          location: prevContacts.location?.trim() || selection.location || '',
          website: prevContacts.website?.trim() || selection.website || '',
        },
        skills: mergedSkills,
        projects: mergedProjects,
      };
    });

    pushToast(
      'SUCCESS',
      'Данные GitHub добавлены',
      `Импортировано навыков: ${selection.skills.length}, проектов: ${selection.projects.length}`,
    );
  };

  // Validation
  const validateForm = (): string | null => {
    if (!form.title.trim()) return 'Укажите название резюме';
    if (!form.fullName.trim()) return 'Укажите ФИО';
    if (!form.position.trim()) return 'Укажите желаемую должность';

    for (let i = 0; i < (form.experience ?? []).length; i++) {
      const exp = form.experience![i];
      if (!exp.company.trim() || !exp.position.trim() || !exp.startDate.trim()) {
        return `Заполните компанию, должность и дату начала в опыте работы #${i + 1}`;
      }
    }

    for (let i = 0; i < (form.education ?? []).length; i++) {
      const edu = form.education![i];
      if (
        !edu.institution.trim() ||
        !edu.degree.trim() ||
        !edu.startDate.trim()
      ) {
        return `Заполните учебное заведение, степень и дату начала в образовании #${i + 1}`;
      }
    }

    for (let i = 0; i < (form.projects ?? []).length; i++) {
      const proj = form.projects![i];
      if (!proj.name.trim()) {
        return `Укажите название проекта #${i + 1}`;
      }
    }

    return null;
  };

  const saveResumeInternal = async (): Promise<string | null> => {
    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      return null;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (isNew || !id) {
        const res = await createResume(form);
        setIsDirty(false);
        setJustSaved(true);
        navigate(`/resumes/${res.resume.id}`, { replace: true });
        return res.resume.id;
      } else {
        await updateResume(id, form);
        setIsDirty(false);
        setJustSaved(true);
        return id;
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.details && err.details.length > 0) {
          setFormError(
            `${err.message}: ${err.details.map((d) => `${d.field} — ${d.message}`).join('; ')}`,
          );
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Не удалось сохранить резюме');
      }
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveResumeInternal();
  };

  const handleExportPdf = async () => {
    setIsExporting(true);
    try {
      let targetId = isNew ? null : id ?? null;
      if (isNew || isDirty) {
        targetId = await saveResumeInternal();
      }
      if (!targetId) return;
      await downloadResumePdf(targetId, form.title);
    } catch (err) {
      pushToast(
        'ERROR',
        'Ошибка экспорта PDF',
        err instanceof ApiError ? err.message : 'Не удалось скачать PDF',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPublicLink = async () => {
    if (isNew || !id) return;
    const url = `${window.location.origin}/public/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast('SUCCESS', 'Публичная ссылка скопирована', url);
    } catch {
      pushToast('INFO', 'Публичная ссылка', url);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center text-slate-500">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm">Загрузка редактора резюме...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Ошибка загрузки резюме
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">{loadError}</p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Вернуться к списку
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
      {/* Top Action Toolbar */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50"
            title="Назад к дашборду"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-slate-900 sm:text-lg">
              {isNew ? 'Новое резюме' : form.title || 'Редактирование резюме'}
            </h1>
            <p className="text-xs text-slate-500">
              {isDirty
                ? 'Есть несохранённые изменения'
                : justSaved
                  ? 'Все изменения сохранены'
                  : 'Редактор и предпросмотр в реальном времени'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsGitHubModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 sm:text-sm"
          >
            <Github className="h-4 w-4" />
            Импорт из GitHub
          </button>

          <button
            type="button"
            disabled={isExporting || isSaving}
            onClick={() => void handleExportPdf()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 sm:text-sm"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
            ) : (
              <FileDown className="h-4 w-4 text-sky-600" />
            )}
            Скачать PDF
          </button>

          {!isNew && form.isPublic && (
            <button
              type="button"
              onClick={() => void handleCopyPublicLink()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 sm:text-sm"
            >
              <Globe className="h-4 w-4" />
              Ссылка
            </button>
          )}

          <button
            type="submit"
            form="resume-editor-form"
            disabled={isSaving}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 sm:flex-none sm:text-sm"
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : justSaved && !isDirty ? (
              <Check className="h-4 w-4" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {isSaving ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Mobile/Tablet Tabs (< lg) */}
      <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('editor')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === 'editor'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <PenLine className="h-4 w-4" />
          Редактор
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('preview')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === 'preview'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Eye className="h-4 w-4" />
          Предпросмотр
        </button>
      </div>

      {/* Split Screen (Desktop lg:) / Tabbed (Mobile/Tablet) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left: Form */}
        <form
          id="resume-editor-form"
          onSubmit={handleSave}
          className={`space-y-6 ${
            mobileTab === 'editor' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Main Info */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Основная информация
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(form.isPublic)}
                  onChange={(e) => updateField('isPublic', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Публичное резюме
              </label>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Название резюме *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  placeholder="Например: Backend Node.js Developer"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  ФИО *
                </label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  placeholder="Иван Иванов"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Желаемая должность *
                </label>
                <input
                  type="text"
                  required
                  value={form.position}
                  onChange={(e) => updateField('position', e.target.value)}
                  placeholder="Senior TypeScript Engineer"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">
                  О себе
                </label>
                <textarea
                  rows={3}
                  value={form.summary ?? ''}
                  onChange={(e) => updateField('summary', e.target.value)}
                  placeholder="Кратко опишите ключевой опыт, достижения и профессиональные цели..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          </section>

          {/* Contacts */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-base font-bold text-slate-900">Контакты</h2>
            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Email
                </label>
                <input
                  type="email"
                  value={form.contacts?.email ?? ''}
                  onChange={(e) => updateContact('email', e.target.value)}
                  placeholder="ivan@example.com"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Телефон
                </label>
                <input
                  type="text"
                  value={form.contacts?.phone ?? ''}
                  onChange={(e) => updateContact('phone', e.target.value)}
                  placeholder="+375 29 123-45-67"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Город / Локация
                </label>
                <input
                  type="text"
                  value={form.contacts?.location ?? ''}
                  onChange={(e) => updateContact('location', e.target.value)}
                  placeholder="Минск"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Telegram
                </label>
                <input
                  type="text"
                  value={form.contacts?.telegram ?? ''}
                  onChange={(e) => updateContact('telegram', e.target.value)}
                  placeholder="@username"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  GitHub
                </label>
                <input
                  type="text"
                  value={form.contacts?.github ?? ''}
                  onChange={(e) => updateContact('github', e.target.value)}
                  placeholder="https://github.com/username"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">
                  Сайт / Портфолио
                </label>
                <input
                  type="text"
                  value={form.contacts?.website ?? ''}
                  onChange={(e) => updateContact('website', e.target.value)}
                  placeholder="https://portfolio.dev"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600">
                  LinkedIn
                </label>
                <input
                  type="text"
                  value={form.contacts?.linkedin ?? ''}
                  onChange={(e) => updateContact('linkedin', e.target.value)}
                  placeholder="https://linkedin.com/in/username"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          </section>

          {/* Skills */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-base font-bold text-slate-900">Навыки</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Введите навык и нажмите Enter или кнопку «Добавить» (можно через
              запятую)
            </p>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSkillsFromInput(skillInput);
                  }
                }}
                placeholder="TypeScript, React, PostgreSQL..."
                className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={() => addSkillsFromInput(skillInput)}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 sm:text-sm"
              >
                <Plus className="h-4 w-4" />
                Добавить
              </button>
            </div>

            {(form.skills ?? []).length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-2">
                {(form.skills ?? []).map((skill, idx) => (
                  <span
                    key={`${skill}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
                  >
                    {skill}
                    <button
                      type="button"
                      onClick={() => removeSkill(idx)}
                      aria-label={`Удалить навык ${skill}`}
                      className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 hover:text-indigo-800"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Experience */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Опыт работы</h2>
              <button
                type="button"
                onClick={addExperience}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Добавить место
              </button>
            </div>

            {(form.experience ?? []).length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Опыт работы пока не добавлен.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {(form.experience ?? []).map((exp, idx) => (
                  <div
                    key={exp.id || idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        Опыт #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeExperience(idx)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Удалить
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Компания *
                        </label>
                        <input
                          type="text"
                          value={exp.company}
                          onChange={(e) =>
                            updateExperienceItem(idx, {
                              company: e.target.value,
                            })
                          }
                          placeholder="TechCorp"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Должность *
                        </label>
                        <input
                          type="text"
                          value={exp.position}
                          onChange={(e) =>
                            updateExperienceItem(idx, {
                              position: e.target.value,
                            })
                          }
                          placeholder="Backend Developer"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Дата начала *
                        </label>
                        <input
                          type="text"
                          value={exp.startDate}
                          onChange={(e) =>
                            updateExperienceItem(idx, {
                              startDate: e.target.value,
                            })
                          }
                          placeholder="2022-03 или Март 2022"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Дата окончания
                        </label>
                        <input
                          type="text"
                          disabled={Boolean(exp.current)}
                          value={exp.current ? '' : exp.endDate ?? ''}
                          onChange={(e) =>
                            updateExperienceItem(idx, {
                              endDate: e.target.value,
                            })
                          }
                          placeholder={
                            exp.current ? 'По настоящее время' : '2024-08'
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                          <input
                            type="checkbox"
                            checked={Boolean(exp.current)}
                            onChange={(e) =>
                              updateExperienceItem(idx, {
                                current: e.target.checked,
                                endDate: e.target.checked ? null : '',
                              })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          Работаю здесь сейчас
                        </label>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Обязанности и достижения
                        </label>
                        <textarea
                          rows={2}
                          value={exp.description ?? ''}
                          onChange={(e) =>
                            updateExperienceItem(idx, {
                              description: e.target.value,
                            })
                          }
                          placeholder="Проектирование REST API, оптимизация PostgreSQL..."
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Education */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Образование</h2>
              <button
                type="button"
                onClick={addEducation}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Добавить
              </button>
            </div>

            {(form.education ?? []).length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Образование пока не добавлено.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {(form.education ?? []).map((edu, idx) => (
                  <div
                    key={edu.id || idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        Образование #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeEducation(idx)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Удалить
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Учебное заведение *
                        </label>
                        <input
                          type="text"
                          value={edu.institution}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              institution: e.target.value,
                            })
                          }
                          placeholder="БГУИР"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Степень *
                        </label>
                        <input
                          type="text"
                          value={edu.degree}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              degree: e.target.value,
                            })
                          }
                          placeholder="Бакалавр"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Специальность
                        </label>
                        <input
                          type="text"
                          value={edu.fieldOfStudy ?? ''}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              fieldOfStudy: e.target.value,
                            })
                          }
                          placeholder="Программная инженерия"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Год / дата начала *
                        </label>
                        <input
                          type="text"
                          value={edu.startDate}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              startDate: e.target.value,
                            })
                          }
                          placeholder="2022-09"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Год / дата окончания
                        </label>
                        <input
                          type="text"
                          value={edu.endDate ?? ''}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              endDate: e.target.value,
                            })
                          }
                          placeholder="2026-06"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Дополнительно
                        </label>
                        <textarea
                          rows={2}
                          value={edu.description ?? ''}
                          onChange={(e) =>
                            updateEducationItem(idx, {
                              description: e.target.value,
                            })
                          }
                          placeholder="Курсы, научные работы, средний балл..."
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Projects */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Проекты</h2>
              <button
                type="button"
                onClick={addProject}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Добавить проект
              </button>
            </div>

            {(form.projects ?? []).length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Добавьте проекты вручную или нажмите «Импорт из GitHub» выше.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {(form.projects ?? []).map((proj, idx) => (
                  <div
                    key={proj.id || idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        Проект #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeProject(idx)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Удалить
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Название *
                        </label>
                        <input
                          type="text"
                          value={proj.name}
                          onChange={(e) =>
                            updateProjectItem(idx, { name: e.target.value })
                          }
                          placeholder="resume-builder"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Ссылка (URL)
                        </label>
                        <input
                          type="text"
                          value={proj.url ?? ''}
                          onChange={(e) =>
                            updateProjectItem(idx, { url: e.target.value })
                          }
                          placeholder="https://github.com/user/repo"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Технологии (через запятую)
                        </label>
                        <input
                          type="text"
                          value={
                            projectTechInputs[idx] ??
                            (proj.technologies ?? []).join(', ')
                          }
                          onChange={(e) => {
                            const raw = e.target.value;
                            setProjectTechInputs((prev) => ({
                              ...prev,
                              [idx]: raw,
                            }));
                            const parsed = raw
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean);
                            updateProjectItem(idx, { technologies: parsed });
                          }}
                          placeholder="TypeScript, React, PostgreSQL"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Описание
                        </label>
                        <textarea
                          rows={2}
                          value={proj.description ?? ''}
                          onChange={(e) =>
                            updateProjectItem(idx, {
                              description: e.target.value,
                            })
                          }
                          placeholder="Краткое описание архитектуры и результата..."
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </form>

        {/* Right: Live Preview */}
        <aside
          className={`lg:sticky lg:top-20 ${
            mobileTab === 'preview' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="mb-2 hidden items-center justify-between px-1 lg:flex">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Предпросмотр в реальном времени
            </span>
          </div>
          <div className="custom-scrollbar lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-1">
            <ResumePreview data={form} />
          </div>
        </aside>
      </div>

      <GitHubImportModal
        isOpen={isGitHubModalOpen}
        onClose={() => setIsGitHubModalOpen(false)}
        onApply={handleApplyGitHub}
      />
    </div>
  );
};
