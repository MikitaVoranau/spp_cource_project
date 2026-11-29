import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  FileDown,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import { ApiError, downloadResumePdf } from '../api/client';
import { getPublicResumeById } from '../api/resumes';
import { ResumePreview } from '../components/ResumePreview';
import type { ResumeDTO } from '../types/api';

export const PublicResumePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [resume, setResume] = useState<ResumeDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!id) {
      setErrorMessage('Некорректный идентификатор резюме');
      setPdfError(null);
      setIsLoading(false);
      return;
    }

    (async () => {
      setIsLoading(true);
      setErrorMessage(null);
      setPdfError(null);
      try {
        const res = await getPublicResumeById(id);
        if (!cancelled) {
          setResume(res.resume);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiError && err.status === 404) {
            setErrorMessage(
              'Публичное резюме не найдено или автор ограничил доступ.',
            );
          } else if (err instanceof ApiError) {
            setErrorMessage(err.message);
          } else {
            setErrorMessage('Не удалось загрузить резюме');
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleDownloadPdf = async () => {
    if (!resume) return;
    setIsExporting(true);
    setPdfError(null);
    try {
      await downloadResumePdf(resume.id, resume.title);
    } catch (err) {
      if (err instanceof ApiError) {
        setPdfError(err.message || 'Не удалось скачать PDF');
      } else {
        setPdfError(
          'Не удалось скачать PDF. Проверьте подключение и попробуйте снова.',
        );
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-4 sm:h-16 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-900"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <FileText className="h-4 w-4" />
            </div>
            <span>ResumeBuilder</span>
          </Link>

          <div className="flex items-center gap-2">
            {resume && (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 sm:px-4 sm:py-2 sm:text-sm"
              >
                {isExporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileDown className="h-4 w-4" />
                )}
                Скачать PDF
              </button>
            )}
            <Link
              to="/login"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:py-2 sm:text-sm"
            >
              Войти
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-3 py-6 sm:px-6 sm:py-10">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-500">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
            <p className="mt-3 text-sm">Загрузка резюме...</p>
          </div>
        ) : errorMessage ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-bold text-slate-900">
              Резюме недоступно
            </h1>
            <p className="mt-2 text-sm text-slate-600">{errorMessage}</p>
            <Link
              to="/"
              className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <ArrowLeft className="h-4 w-4" />
              На главную
            </Link>
          </div>
        ) : (
          resume && (
            <>
              {pdfError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0 break-words">{pdfError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPdfError(null)}
                    aria-label="Закрыть сообщение об ошибке"
                    className="shrink-0 rounded-lg p-1 text-rose-500 transition hover:bg-rose-100 hover:text-rose-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              <ResumePreview data={resume} />
            </>
          )
        )}
      </main>
    </div>
  );
};
