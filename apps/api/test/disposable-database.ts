import { PrismaClient } from '@prisma/client';

export async function assertDisposableDatabase() {
  const { DATABASE_URL, CRM_E2E_ISOLATED, CRM_TEST_DATABASE, CRM_TEST_ROLE, CRM_TEST_SYSTEM_ID } = process.env;
  if (CRM_E2E_ISOLATED !== '1' || !DATABASE_URL || !CRM_TEST_DATABASE ||
      !/^stage[56]_[a-z0-9_]+$/.test(CRM_TEST_DATABASE) || !CRM_TEST_ROLE ||
      !/^crm_test_[a-z0-9_]+$/.test(CRM_TEST_ROLE) || !/^\d+$/.test(CRM_TEST_SYSTEM_ID ?? '')) {
    throw new Error('Run these suites with scripts/regression/run.py against a new disposable PostgreSQL cluster');
  }
  let target: URL;
  try {
    target = new URL(DATABASE_URL);
  } catch {
    throw new Error('Invalid disposable PostgreSQL URL');
  }
  if (target.protocol !== 'postgresql:' || target.hostname !== '127.0.0.1' ||
      target.pathname !== '/' + CRM_TEST_DATABASE || target.username !== CRM_TEST_ROLE ||
      !target.port || !target.password || target.search || target.hash) {
    throw new Error('Unexpected disposable PostgreSQL URL');
  }
  const probe = new PrismaClient({ datasourceUrl: DATABASE_URL });
  try {
    const [server] = await probe.$queryRaw<{ database: string; role: string; instance: string; host: string }[]>`
      SELECT current_database()::text AS database, current_user::text AS role,
        system_identifier::text AS instance, host(inet_server_addr()) AS host FROM pg_control_system()
    `;
    if (server?.database !== CRM_TEST_DATABASE || server.role !== CRM_TEST_ROLE ||
        server.instance !== CRM_TEST_SYSTEM_ID || server.host !== '127.0.0.1') {
      throw new Error('Identity of the disposable PostgreSQL cluster does not match');
    }
  } finally {
    await probe.$disconnect();
  }
}
