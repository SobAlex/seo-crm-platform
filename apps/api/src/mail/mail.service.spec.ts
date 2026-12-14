import { Logger } from '@nestjs/common';
import { createServer, type Socket } from 'node:net';
import { MailService } from './mail.service';

describe('SMTP transport outcomes', () => {
  const originalEnv = { ...process.env };
  const mail = new MailService();
  const input = { title: 'Отчёт', companyName: 'Тест', pdf: Buffer.from('%PDF-1.4\n') };
  let sockets: Socket[];
  let listening: ReturnType<typeof createServer> | undefined;

  beforeEach(() => {
    sockets = [];
    delete process.env.SMTP_USER;
    delete process.env.SMTP_HOST;
    delete process.env.CRM_RUNTIME_SMTP_MODE;
    delete process.env.CRM_SMTP_ALLOWED_RECIPIENTS;
    Object.assign(process.env, { CRM_DEPLOYMENT: 'isolated-test', SMTP_SECURE: 'false', SMTP_FROM: 'local@example.test' });
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    sockets.forEach(socket => socket.destroy());
    if (listening) await new Promise<void>(resolve => { listening!.close(() => resolve()); });
    listening = undefined;
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  async function runLocalSmtp(result: number | 'drop') {
    listening = createServer(socket => {
      sockets.push(socket);
      socket.setEncoding('utf8');
      socket.write('220 localhost stage-test\r\n');
      let input = '';
      let data = false;
      socket.on('data', (chunk: string) => {
        input += chunk;
        let end: number;
        while ((end = input.indexOf('\r\n')) >= 0) {
          const line = input.slice(0, end);
          input = input.slice(end + 2);
          if (data) {
            if (line !== '.') continue;
            if (result === 'drop') return socket.destroy();
            data = false;
            socket.write('250 queued by local SMTP\r\n');
          } else if (line.startsWith('RCPT TO') && result !== 250 && result !== 'drop') {
            socket.write(`${result} local SMTP rejection\r\n`);
          } else if (line === 'DATA') {
            data = true;
            socket.write('354 send body\r\n');
          } else if (line === 'QUIT') {
            socket.end('221 closing\r\n');
          } else {
            socket.write('250 stage-smtp\r\n');
          }
        }
      });
    });
    await new Promise<void>(resolve => listening!.listen(0, '127.0.0.1', resolve));
    const address = listening.address();
    if (!address || typeof address === 'string') throw new Error('Local SMTP did not start');
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(address.port);
  }

  it.each([[250, { accepted: true }], [550, { accepted: false, failureCode: 'SMTP_550' }],
    [451, { accepted: false, failureCode: 'SMTP_451' }], ['drop', { accepted: false, failureCode: 'SMTP_ERROR' }]] as const)(
    'records local SMTP outcome %s', async (result, expected) => {
      await runLocalSmtp(result);
      expect(await mail.deliverReport('recipient@example.test', input)).toEqual(expected);
    },
  );

  it('blocks non-test recipients before contacting the capture server', async () => {
    await runLocalSmtp(250);
    process.env.CRM_RUNTIME_SMTP_MODE = 'capture';
    expect(await mail.deliverReport('recipient@example.com', input)).toEqual({
      accepted: false, failureCode: 'SMTP_PROFILE_BLOCKED',
    });
    expect(sockets).toHaveLength(0);
    expect(await mail.deliverReport('recipient@example.test', input)).toEqual({ accepted: true });
  });

  it('rejects an unlisted recipient and a recipient list before real SMTP', async () => {
    await runLocalSmtp(250);
    process.env.CRM_RUNTIME_SMTP_MODE = 'real';
    process.env.CRM_SMTP_ALLOWED_RECIPIENTS = 'owner@example.test';
    for (const address of ['other@example.test', 'owner@example.test,other@example.test']) {
      expect(await mail.deliverReport(address, input)).toEqual({
        accepted: false, failureCode: 'SMTP_PROFILE_BLOCKED',
      });
    }
    expect(sockets).toHaveLength(0);
  });

  it('returns failure when SMTP is unavailable', async () => {
    expect(await mail.deliverReport('recipient@example.test', input)).toEqual({ accepted: false, failureCode: 'SMTP_UNAVAILABLE' });
  });
});
