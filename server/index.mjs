import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import nodemailer from 'nodemailer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const app = express();
const PORT = Number(process.env.PORT || 3001);

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', STRICT_CSP);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  next();
});

app.use(cors());
app.use(express.json({ limit: '20mb' }));

function hasEnvSmtp() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    smtpConfigured: hasEnvSmtp(),
    smtpHost: process.env.SMTP_HOST || '',
    smtpUserHint: process.env.SMTP_USER
      ? process.env.SMTP_USER.replace(/(^.).+(@.+)/, '$1***$2')
      : '',
  });
});

app.post('/api/send-email', async (req, res) => {
  try {
    const { to, subject, note, fileName, fileBase64, itemCount, smtpOverride } = req.body || {};

    if (!to || typeof to !== 'string' || !to.includes('@')) {
      return res.status(400).json({ ok: false, error: 'กรุณาระบุอีเมลปลายทางให้ถูกต้อง' });
    }
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ ok: false, error: 'ไม่พบข้อมูลไฟล์ Excel สำหรับแนบส่ง' });
    }

    const useOverride =
      smtpOverride && smtpOverride.host && smtpOverride.user && smtpOverride.pass;

    if (!useOverride && !hasEnvSmtp()) {
      return res.status(400).json({
        ok: false,
        code: 'SMTP_NOT_CONFIGURED',
        error:
          'ยังไม่ได้ตั้งค่า SMTP บนเซิร์ฟเวอร์ กรุณากรอกค่า SMTP ในหน้าต่างนี้ หรือตั้งค่าในไฟล์ .env ก่อนส่งอีเมล',
      });
    }

    const host = useOverride ? String(smtpOverride.host).trim() : process.env.SMTP_HOST;
    const port = Number(useOverride ? smtpOverride.port || 587 : process.env.SMTP_PORT || 587);
    const secure = useOverride
      ? Boolean(smtpOverride.secure) || port === 465
      : process.env.SMTP_SECURE === 'true' || port === 465;
    const user = useOverride ? String(smtpOverride.user).trim() : process.env.SMTP_USER;
    const pass = useOverride ? String(smtpOverride.pass).trim() : process.env.SMTP_PASS;
    const from = useOverride
      ? `CMP Smart Scanner <${user}>`
      : process.env.SMTP_FROM || `CMP Smart Scanner <${user}>`;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const safeFileName = (fileName || 'CMP.xlsx').replace(/[\\/:*?"<>|]/g, '_');
    const fileBuffer = Buffer.from(fileBase64, 'base64');

    const htmlBody = `
      <div style="font-family: 'Segoe UI', Tahoma, sans-serif; color: #023047; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2eef3; border-radius: 14px;">
        <div style="border-bottom: 3px solid #219EBC; padding-bottom: 12px; margin-bottom: 16px;">
          <h2 style="margin: 0; color: #023047; font-size: 18px;">ไฟล์เตรียมจ่าหน้าไปรษณีย์ไทย (CMP Preload)</h2>
          <p style="margin: 4px 0 0; color: #47687a; font-size: 13px;">สร้างจาก CMP Smart Scanner</p>
        </div>
        <p style="font-size: 14px; line-height: 1.6;">
          แนบไฟล์ Excel เทมเพลตจ่าหน้าในประเทศ (<strong>${safeFileName}</strong>) จำนวน <strong>${Number(itemCount) || 0} รายการ</strong> พร้อมอัปโหลดเข้าระบบ <a href="https://cmp.thailandpost.com/" style="color: #219EBC;">cmp.thailandpost.com</a> ได้ทันที
        </p>
        ${note ? `<div style="background:#F7FAFC; padding:12px 14px; border-radius:8px; font-size:13px; color:#023047; margin:12px 0;"><strong>หมายเหตุ:</strong> ${String(note).replace(/</g, '&lt;')}</div>` : ''}
        <p style="font-size: 12px; color: #64748b; margin-top: 20px; border-top: 1px solid #edf2f7; padding-top: 12px;">
          * ระบบ CMP Smart Scanner ไม่จัดเก็บประวัติข้อมูลผู้ส่งและผู้รับเพื่อความปลอดภัยของข้อมูลส่วนบุคคล
        </p>
      </div>
    `;

    const info = await transporter.sendMail({
      from,
      to: to
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      subject: subject || `ไฟล์จ่าหน้า CMP Preload (${Number(itemCount) || 0} รายการ)`,
      html: htmlBody,
      attachments: [
        {
          filename: safeFileName,
          content: fileBuffer,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      ],
    });

    return res.json({
      ok: true,
      messageId: info.messageId,
      accepted: info.accepted,
    });
  } catch (err) {
    console.error('[SMTP Error]', err);
    const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการส่งอีเมล';
    return res.status(500).json({
      ok: false,
      error: `ส่งอีเมลไม่สำเร็จ: ${msg}`,
    });
  }
});

// Serve pre-compressed Brotli OCR assets when available (public/ocr/*.br)
const distDir = path.join(rootDir, 'dist');
if (fs.existsSync(distDir)) {
  app.use('/ocr', (req, res, next) => {
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (acceptEnc.includes('br') && req.path.endsWith('.js')) {
      const brPath = path.join(distDir, 'ocr', path.basename(req.path) + '.br');
      if (fs.existsSync(brPath)) {
        res.setHeader('Content-Encoding', 'br');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        return res.sendFile(brPath);
      }
    }
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    next();
  });
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[CMP Server] Listening on http://localhost:${PORT} (SMTP configured: ${hasEnvSmtp()})`);
});
