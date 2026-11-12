import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOT_CONFIGURED_REASON, createMailer, emailStatus, getMailer } from '@/lib/notify/email';

// A mail server that exists only inside this test: it speaks just enough SMTP
// on a local port for nodemailer to hand a message over, and keeps what it got.
interface TestSmtpServer {
  port: number;
  messages: string[];
  recipients: string[];
  close: () => Promise<void>;
}

function startSmtpServer(behaviour: { refuseRecipient?: boolean } = {}): Promise<TestSmtpServer> {
  const messages: string[] = [];
  const recipients: string[] = [];
  const server: Server = createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    let readingMessage = false;
    socket.write('220 test.invalid ESMTP\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        if (readingMessage) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          messages.push(buffer.slice(0, end));
          buffer = buffer.slice(end + 5);
          readingMessage = false;
          socket.write('250 2.0.0 accepted\r\n');
          continue;
        }
        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd < 0) return;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const command = line.toUpperCase();
        if (command.startsWith('EHLO') || command.startsWith('HELO')) {
          socket.write('250-test.invalid\r\n250 8BITMIME\r\n');
        } else if (command.startsWith('MAIL FROM')) {
          socket.write('250 2.1.0 ok\r\n');
        } else if (command.startsWith('RCPT TO')) {
          if (behaviour.refuseRecipient) {
            socket.write('550 5.1.1 no such mailbox\r\n');
          } else {
            recipients.push(line.slice(line.indexOf(':') + 1).trim());
            socket.write('250 2.1.5 ok\r\n');
          }
        } else if (command === 'DATA') {
          readingMessage = true;
          socket.write('354 go ahead\r\n');
        } else if (command.startsWith('QUIT')) {
          socket.end('221 2.0.0 bye\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        port,
        messages,
        recipients,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

const MESSAGE = {
  to: 'guest@example.com',
  subject: 'We have your enquiry SH-7K3Q9D | Siri Homestay',
  text: 'Dear Asha,\n\nYour enquiry has reached us.\n',
  html: '<!doctype html>\n<html lang="en-IN"><body><p>Dear Asha,</p></body></html>\n',
};

let server: TestSmtpServer | undefined;

afterEach(async () => {
  vi.unstubAllEnvs();
  await server?.close();
  server = undefined;
});

describe('email when it is not configured', () => {
  it('says so instead of failing', () => {
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('MAIL_FROM', '');
    expect(getMailer()).toEqual({ configured: false, reason: NOT_CONFIGURED_REASON });
    expect(emailStatus()).toEqual({
      configured: false,
      from: null,
      host: null,
      note: NOT_CONFIGURED_REASON,
    });
  });

  it('needs both the host and the From address', () => {
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('MAIL_FROM', '');
    expect(getMailer().configured).toBe(false);
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('MAIL_FROM', 'Siri Homestay <bookings@example.com>');
    expect(getMailer().configured).toBe(false);
  });
});

describe('email when it is configured', () => {
  it('reports the host and the From address, never the credentials', () => {
    vi.stubEnv('SMTP_HOST', 'smtp.example.com');
    vi.stubEnv('SMTP_USER', 'mailer-user');
    vi.stubEnv('SMTP_PASSWORD', 'mailer-secret-password');
    vi.stubEnv('MAIL_FROM', 'Siri Homestay <bookings@example.com>');
    const status = emailStatus();
    expect(status).toMatchObject({
      configured: true,
      host: 'smtp.example.com',
      from: 'Siri Homestay <bookings@example.com>',
    });
    expect(JSON.stringify(status)).not.toMatch(/mailer-user|mailer-secret-password/);

    const state = getMailer();
    expect(state.configured).toBe(true);
    if (state.configured) {
      expect(state.mailer.from).toBe('Siri Homestay <bookings@example.com>');
      state.mailer.close();
    }
  });

  it('hands a message to the mail server with a text and an HTML part', async () => {
    server = await startSmtpServer();
    const mailer = createMailer({
      host: '127.0.0.1',
      port: server.port,
      secure: false,
      from: 'Siri Homestay <bookings@example.com>',
    });
    try {
      const result = await mailer.send(MESSAGE);
      expect(result.messageId).toMatch(/^<.+@.+>$/);
    } finally {
      mailer.close();
    }

    expect(server.recipients).toEqual(['<guest@example.com>']);
    expect(server.messages).toHaveLength(1);
    const raw = server.messages[0] ?? '';
    expect(raw).toMatch(/^From: Siri Homestay <bookings@example\.com>\r$/m);
    expect(raw).toMatch(/^To: guest@example\.com\r$/m);
    expect(raw).toMatch(/^Subject: We have your enquiry SH-7K3Q9D \| Siri Homestay\r$/m);
    expect(raw).toMatch(/^Auto-Submitted: auto-generated\r$/m);
    expect(raw).toMatch(/^X-Auto-Response-Suppress: All\r$/m);
    expect(raw).toMatch(/Content-Type: multipart\/alternative/);
    expect(raw).toMatch(/Content-Type: text\/plain/);
    expect(raw).toMatch(/Content-Type: text\/html/);
    expect(raw).toContain('Your enquiry has reached us.');
    expect(raw).toContain('<!doctype html>');
  });

  it("fails with the server's answer when the recipient is refused", async () => {
    server = await startSmtpServer({ refuseRecipient: true });
    const mailer = createMailer({
      host: '127.0.0.1',
      port: server.port,
      secure: false,
      from: 'bookings@example.com',
    });
    try {
      await expect(mailer.send(MESSAGE)).rejects.toMatchObject({
        code: 'EENVELOPE',
        responseCode: 550,
      });
    } finally {
      mailer.close();
    }
    expect(server.messages).toHaveLength(0);
  });

  it('fails, rather than hangs, when nothing is listening', async () => {
    const closed = await startSmtpServer();
    const { port } = closed;
    await closed.close();
    const mailer = createMailer({
      host: '127.0.0.1',
      port,
      secure: false,
      from: 'bookings@example.com',
    });
    try {
      await expect(mailer.send(MESSAGE)).rejects.toThrow();
    } finally {
      mailer.close();
    }
  });
});
