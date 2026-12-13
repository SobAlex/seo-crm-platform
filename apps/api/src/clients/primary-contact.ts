import type { Prisma } from '@prisma/client';

export const primaryContactEmailSelection = {
  where: { isPrimary: true },
  select: { email: true },
  take: 1,
} satisfies Prisma.Client$contactsArgs;

export function primaryContactEmail(
  client: { contactEmail: string | null; contacts: { email: string | null }[] } | null,
): string {
  if (!client) return '';
  const [primary] = client.contacts;
  return (primary ? primary.email : client.contactEmail) ?? '';
}
