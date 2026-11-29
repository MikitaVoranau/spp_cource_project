import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { ResumeDTO } from '../types/dto';
import { AppError } from '../utils/AppError';

function resolveFontPath(filename: string): string {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts', filename),
    path.resolve(process.cwd(), 'assets/fonts', filename),
    path.resolve(process.cwd(), 'backend/assets/fonts', filename),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new AppError(
    500,
    'INTERNAL_SERVER_ERROR',
    `Bundled font file not found: ${filename}`
  );
}

function formatDateRange(
  startDate: string,
  endDate?: string | null,
  current?: boolean
): string {
  if (current || !endDate) {
    return `${startDate} — настоящее время`;
  }
  return `${startDate} — ${endDate}`;
}

function safeHttpUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

export async function generateResumePdfBuffer(
  resume: ResumeDTO
): Promise<Buffer> {
  const regularFont = resolveFontPath('Arial.ttf');
  const boldFont = resolveFontPath('Arial-Bold.ttf');

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: resume.title,
        Author: resume.fullName,
        Subject: resume.position,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    doc.registerFont('Regular', regularFont);
    doc.registerFont('Bold', boldFont);
    doc.font('Regular');

    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    const ensureSpace = (minHeight: number) => {
      const bottomLimit = doc.page.height - doc.page.margins.bottom;
      if (doc.y + minHeight > bottomLimit) {
        doc.addPage();
      }
    };

    const drawSectionHeader = (title: string) => {
      ensureSpace(40);
      doc.moveDown(0.7);
      doc
        .font('Bold')
        .fontSize(12)
        .fillColor('#1e293b')
        .text(title.toUpperCase(), { width: pageWidth });
      const lineY = doc.y + 2;
      doc
        .moveTo(doc.page.margins.left, lineY)
        .lineTo(doc.page.margins.left + pageWidth, lineY)
        .lineWidth(0.8)
        .strokeColor('#cbd5e1')
        .stroke();
      doc.moveDown(0.5);
      doc.font('Regular').fillColor('#0f172a');
    };

    // Header: Full Name & Position
    doc
      .font('Bold')
      .fontSize(21)
      .fillColor('#0f172a')
      .text(resume.fullName, { width: pageWidth });

    doc
      .font('Regular')
      .fontSize(13)
      .fillColor('#2563eb')
      .text(resume.position, { width: pageWidth });

    // Contacts
    const contactEntries: string[] = [];
    if (resume.contacts.email) contactEntries.push(`Email: ${resume.contacts.email}`);
    if (resume.contacts.phone) contactEntries.push(`Тел.: ${resume.contacts.phone}`);
    if (resume.contacts.location) contactEntries.push(`Город: ${resume.contacts.location}`);
    if (resume.contacts.telegram) contactEntries.push(`Telegram: ${resume.contacts.telegram}`);
    if (resume.contacts.github) contactEntries.push(`GitHub: ${resume.contacts.github}`);
    if (resume.contacts.linkedin) contactEntries.push(`LinkedIn: ${resume.contacts.linkedin}`);
    if (resume.contacts.website) contactEntries.push(`Сайт: ${resume.contacts.website}`);

    if (contactEntries.length > 0) {
      doc.moveDown(0.35);
      doc
        .font('Regular')
        .fontSize(9.5)
        .fillColor('#475569')
        .text(contactEntries.join('  |  '), { width: pageWidth, lineGap: 2 });
    }

    // Summary
    if (resume.summary && resume.summary.trim().length > 0) {
      drawSectionHeader('О себе');
      doc
        .font('Regular')
        .fontSize(10.5)
        .fillColor('#1e293b')
        .text(resume.summary.trim(), { width: pageWidth, lineGap: 3 });
    }

    // Skills
    if (resume.skills.length > 0) {
      drawSectionHeader('Навыки');
      doc
        .font('Regular')
        .fontSize(10.5)
        .fillColor('#1e293b')
        .text(resume.skills.join(' • '), { width: pageWidth, lineGap: 3 });
    }

    // Experience
    if (resume.experience.length > 0) {
      drawSectionHeader('Опыт работы');
      for (const exp of resume.experience) {
        ensureSpace(55);
        doc
          .font('Bold')
          .fontSize(11)
          .fillColor('#0f172a')
          .text(`${exp.position} — ${exp.company}`, { width: pageWidth });
        doc
          .font('Regular')
          .fontSize(9.5)
          .fillColor('#64748b')
          .text(formatDateRange(exp.startDate, exp.endDate, exp.current), {
            width: pageWidth,
          });
        if (exp.description && exp.description.trim().length > 0) {
          doc.moveDown(0.2);
          doc
            .font('Regular')
            .fontSize(10)
            .fillColor('#1e293b')
            .text(exp.description.trim(), { width: pageWidth, lineGap: 2 });
        }
        doc.moveDown(0.45);
      }
    }

    // Education
    if (resume.education.length > 0) {
      drawSectionHeader('Образование');
      for (const edu of resume.education) {
        ensureSpace(50);
        const degreeLine = edu.fieldOfStudy
          ? `${edu.degree} — ${edu.fieldOfStudy}`
          : edu.degree;
        doc
          .font('Bold')
          .fontSize(11)
          .fillColor('#0f172a')
          .text(edu.institution, { width: pageWidth });
        doc
          .font('Regular')
          .fontSize(10)
          .fillColor('#334155')
          .text(degreeLine, { width: pageWidth });
        doc
          .font('Regular')
          .fontSize(9.5)
          .fillColor('#64748b')
          .text(formatDateRange(edu.startDate, edu.endDate), {
            width: pageWidth,
          });
        if (edu.description && edu.description.trim().length > 0) {
          doc.moveDown(0.2);
          doc
            .font('Regular')
            .fontSize(10)
            .fillColor('#1e293b')
            .text(edu.description.trim(), { width: pageWidth, lineGap: 2 });
        }
        doc.moveDown(0.45);
      }
    }

    // Projects
    if (resume.projects.length > 0) {
      drawSectionHeader('Проекты');
      for (const proj of resume.projects) {
        ensureSpace(50);
        const starsSuffix =
          typeof proj.stars === 'number' && proj.stars > 0
            ? ` (★ ${proj.stars})`
            : '';
        doc
          .font('Bold')
          .fontSize(11)
          .fillColor('#0f172a')
          .text(`${proj.name}${starsSuffix}`, { width: pageWidth });
        if (proj.url && proj.url.trim().length > 0) {
          const trimmedUrl = proj.url.trim();
          const safeLink = safeHttpUrl(trimmedUrl);
          doc
            .font('Regular')
            .fontSize(9.5)
            .fillColor(safeLink ? '#2563eb' : '#475569')
            .text(
              trimmedUrl,
              safeLink ? { width: pageWidth, link: safeLink } : { width: pageWidth }
            );
        }
        if (proj.technologies && proj.technologies.length > 0) {
          doc
            .font('Regular')
            .fontSize(9.5)
            .fillColor('#475569')
            .text(`Технологии: ${proj.technologies.join(', ')}`, {
              width: pageWidth,
            });
        }
        if (proj.description && proj.description.trim().length > 0) {
          doc.moveDown(0.2);
          doc
            .font('Regular')
            .fontSize(10)
            .fillColor('#1e293b')
            .text(proj.description.trim(), { width: pageWidth, lineGap: 2 });
        }
        doc.moveDown(0.45);
      }
    }

    doc.end();
  });
}
