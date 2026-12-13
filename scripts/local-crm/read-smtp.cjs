const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');

const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'];
try {
  const env = parseEnv(readFileSync(process.argv[2], 'utf8'));
  const smtp = Object.fromEntries(keys.map(key => [key, env[key] ?? '']));
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(smtp.SMTP_HOST) ||
      !/^\d+$/.test(smtp.SMTP_PORT) || +smtp.SMTP_PORT < 1 || +smtp.SMTP_PORT > 65535 ||
      !['true', 'false'].includes(smtp.SMTP_SECURE) || !smtp.SMTP_USER.trim() ||
      !smtp.SMTP_PASS || !smtp.SMTP_FROM.trim() || /[\r\n]/.test(smtp.SMTP_FROM)) {
    process.exitCode = 1;
  } else {
    process.stdout.write(JSON.stringify(smtp));
  }
} catch {
  process.exitCode = 1;
}
