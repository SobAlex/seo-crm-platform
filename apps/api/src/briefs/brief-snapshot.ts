import { BriefFieldType, Prisma, PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';

export type BriefQuestionType = 'TEXT' | 'CHECKBOX' | 'RADIO';

/** Приводит тип вопроса к одному из 3 поддерживаемых типов (legacy SELECT → RADIO). */
export function normalizeBriefFieldType(type: BriefFieldType | string): BriefQuestionType {
  if (type === BriefFieldType.CHECKBOX || type === 'CHECKBOX') return 'CHECKBOX';
  if (type === BriefFieldType.RADIO || type === BriefFieldType.SELECT || type === 'RADIO' || type === 'SELECT') {
    return 'RADIO';
  }
  return 'TEXT';
}

export function normalizeBriefOptions(options: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(options)) return [];
  return options.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
}

export function generateBriefPublicToken(): string {
  return randomBytes(12).toString('hex');
}

export interface TemplateQuestionLike {
  id?: string;
  question: string;
  description: string | null;
  fieldType: BriefFieldType;
  options: Prisma.JsonValue | null;
  sortOrder: number;
  isRequired: boolean;
}

export function mapTemplateQuestionsForSnapshot(questions: TemplateQuestionLike[]) {
  return questions.map((item, idx) => ({
    question: item.question,
    description: item.description,
    fieldType: normalizeBriefFieldType(item.fieldType) as BriefFieldType,
    options: normalizeBriefOptions(item.options),
    sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
    isRequired: Boolean(item.isRequired),
  }));
}

/**
 * Для старых записей ClientBrief без снапшота ClientBriefQuestion лениво материализует
 * вопросы из привязанного шаблона агентства, чтобы ответы не терялись при обновлении шаблона.
 */
export async function ensureClientBriefQuestions(
  prisma: PrismaClient | Prisma.TransactionClient,
  briefId: string,
  briefTemplateId: string | null,
) {
  const existing = await prisma.clientBriefQuestion.findMany({
    where: { briefId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  if (existing.length > 0 || !briefTemplateId) return existing;

  const tplQuestions = await prisma.briefQuestionTemplate.findMany({
    where: { briefTemplateId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  if (!tplQuestions.length) return [];

  await prisma.clientBriefQuestion.createMany({
    data: mapTemplateQuestionsForSnapshot(tplQuestions).map((q) => ({
      briefId,
      ...q,
    })),
  });

  return prisma.clientBriefQuestion.findMany({
    where: { briefId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
}
