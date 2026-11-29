import React from 'react';
import {
  Briefcase,
  ExternalLink,
  FolderGit2,
  Github,
  Globe,
  GraduationCap,
  Linkedin,
  Mail,
  MapPin,
  Phone,
  Send,
  Star,
} from 'lucide-react';
import type { ResumePayload } from '../types/api';

interface ResumePreviewProps {
  data: ResumePayload;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const ResumePreview: React.FC<ResumePreviewProps> = ({ data }) => {
  const contacts = data.contacts ?? {};
  const skills = data.skills ?? [];
  const experience = data.experience ?? [];
  const education = data.education ?? [];
  const projects = data.projects ?? [];

  const hasContacts = Boolean(
    contacts.email?.trim() ||
      contacts.phone?.trim() ||
      contacts.location?.trim() ||
      contacts.website?.trim() ||
      contacts.github?.trim() ||
      contacts.linkedin?.trim() ||
      contacts.telegram?.trim(),
  );

  return (
    <article className="mx-auto w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
      {/* Header */}
      <header className="border-b-2 border-indigo-600 pb-5">
        <h1 className="break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {data.fullName.trim() || 'Ваше Имя и Фамилия'}
        </h1>
        <p className="mt-1 break-words text-base font-medium text-indigo-600 sm:text-lg">
          {data.position.trim() || 'Желаемая должность'}
        </p>

        {hasContacts && (
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600 sm:text-sm">
            {contacts.email?.trim() && (
              <a
                href={`mailto:${contacts.email.trim()}`}
                className="inline-flex items-center gap-1.5 break-all hover:text-indigo-600"
              >
                <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.email.trim()}</span>
              </a>
            )}
            {contacts.phone?.trim() && (
              <a
                href={`tel:${contacts.phone.trim()}`}
                className="inline-flex items-center gap-1.5 hover:text-indigo-600"
              >
                <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.phone.trim()}</span>
              </a>
            )}
            {contacts.location?.trim() && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.location.trim()}</span>
              </span>
            )}
            {contacts.website?.trim() && (
              <a
                href={normalizeUrl(contacts.website)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 break-all hover:text-indigo-600"
              >
                <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.website.trim()}</span>
              </a>
            )}
            {contacts.github?.trim() && (
              <a
                href={normalizeUrl(contacts.github)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 break-all hover:text-indigo-600"
              >
                <Github className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.github.trim()}</span>
              </a>
            )}
            {contacts.linkedin?.trim() && (
              <a
                href={normalizeUrl(contacts.linkedin)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 break-all hover:text-indigo-600"
              >
                <Linkedin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.linkedin.trim()}</span>
              </a>
            )}
            {contacts.telegram?.trim() && (
              <span className="inline-flex items-center gap-1.5 break-all">
                <Send className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>{contacts.telegram.trim()}</span>
              </span>
            )}
          </div>
        )}
      </header>

      {/* Summary */}
      {data.summary?.trim() && (
        <section className="mt-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            О себе
          </h2>
          <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-slate-700">
            {data.summary.trim()}
          </p>
        </section>
      )}

      {/* Skills */}
      {skills.length > 0 && (
        <section className="mt-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Навыки
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {skills.map((skill, idx) => (
              <span
                key={`${skill}-${idx}`}
                className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700"
              >
                {skill}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Experience */}
      {experience.length > 0 && (
        <section className="mt-6">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Briefcase className="h-3.5 w-3.5" />
            Опыт работы
          </h2>
          <div className="mt-3 space-y-4">
            {experience.map((exp, idx) => (
              <div
                key={exp.id || idx}
                className="border-l-2 border-slate-200 pl-3.5"
              >
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                  <h3 className="break-words text-sm font-semibold text-slate-900">
                    {exp.position.trim() || 'Должность'}
                  </h3>
                  <span className="shrink-0 text-xs text-slate-500">
                    {exp.startDate.trim() || 'Начало'} —{' '}
                    {exp.current
                      ? 'по настоящее время'
                      : exp.endDate?.trim() || 'Окончание'}
                  </span>
                </div>
                <p className="break-words text-xs font-medium text-indigo-600">
                  {exp.company.trim() || 'Компания'}
                </p>
                {exp.description?.trim() && (
                  <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600 sm:text-sm">
                    {exp.description.trim()}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Projects */}
      {projects.length > 0 && (
        <section className="mt-6">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            <FolderGit2 className="h-3.5 w-3.5" />
            Проекты
          </h2>
          <div className="mt-3 space-y-3.5">
            {projects.map((proj, idx) => (
              <div
                key={proj.id || idx}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold text-slate-900">
                      {proj.name.trim() || 'Название проекта'}
                    </h3>
                    {proj.url?.trim() && (
                      <a
                        href={normalizeUrl(proj.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Ссылка
                      </a>
                    )}
                  </div>
                  {typeof proj.stars === 'number' && proj.stars > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                      {proj.stars}
                    </span>
                  )}
                </div>

                {proj.description?.trim() && (
                  <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">
                    {proj.description.trim()}
                  </p>
                )}

                {proj.technologies && proj.technologies.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {proj.technologies.map((tech, tIdx) => (
                      <span
                        key={`${tech}-${tIdx}`}
                        className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Education */}
      {education.length > 0 && (
        <section className="mt-6">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            <GraduationCap className="h-3.5 w-3.5" />
            Образование
          </h2>
          <div className="mt-3 space-y-3.5">
            {education.map((edu, idx) => (
              <div
                key={edu.id || idx}
                className="border-l-2 border-slate-200 pl-3.5"
              >
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
                  <h3 className="break-words text-sm font-semibold text-slate-900">
                    {edu.institution.trim() || 'Учебное заведение'}
                  </h3>
                  <span className="shrink-0 text-xs text-slate-500">
                    {edu.startDate.trim() || 'Начало'}
                    {edu.endDate?.trim() ? ` — ${edu.endDate.trim()}` : ''}
                  </span>
                </div>
                <p className="break-words text-xs font-medium text-slate-700">
                  {edu.degree.trim() || 'Степень'}
                  {edu.fieldOfStudy?.trim()
                    ? ` · ${edu.fieldOfStudy.trim()}`
                    : ''}
                </p>
                {edu.description?.trim() && (
                  <p className="mt-1 whitespace-pre-line break-words text-xs text-slate-600">
                    {edu.description.trim()}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </article>
  );
};
