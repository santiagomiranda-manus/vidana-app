import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { initializeApp } from 'firebase-admin/app';
import { Resend } from 'resend';
import { defineSecret } from 'firebase-functions/params';
import { SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'crypto';

initializeApp();

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const resendApiKey = defineSecret('RESEND_API_KEY');
const poConfirmSecret = defineSecret('PO_CONFIRM_SECRET');

// ─── Sync user role & companyId to Firebase Auth custom claims ────────────────
// This eliminates the need for get() calls in Firestore security rules,
// preventing intermittent "permission denied" errors from concurrent queries.

export const onUserProfileWrite = onDocumentWritten(
  { document: 'users/{userId}' },
  async (event) => {
    const userId = event.params.userId;
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();

    // Skip if only _claimsUpdatedAt changed (prevents infinite loop)
    if (before && after) {
      const { _claimsUpdatedAt: _a, ...beforeRest } = before;
      const { _claimsUpdatedAt: _b, ...afterRest } = after;
      if (JSON.stringify(beforeRest) === JSON.stringify(afterRest)) return;
    }

    if (!after) {
      // User deleted — clear claims
      await getAuth().setCustomUserClaims(userId, {});
      console.log(`[claims] Cleared claims for deleted user ${userId}`);
      return;
    }

    const claims: Record<string, string> = {};
    if (after.role) claims.role = after.role;
    if (after.companyId) claims.companyId = after.companyId;

    try {
      await getAuth().setCustomUserClaims(userId, claims);
      // Write a timestamp so the client knows to refresh its token
      await getFirestore().collection('users').doc(userId).update({
        _claimsUpdatedAt: FieldValue.serverTimestamp(),
      });
      console.log(`[claims] Set claims for ${userId}:`, claims);
    } catch (err) {
      console.error(`[claims] Failed to set claims for ${userId}:`, err);
    }
  }
);

interface SendInvoiceEmailData {
  companyId: string;
  companyName: string;
  billingEmail: string;
  month: string;           // 'yyyy-MM'
  totalMeals: number;
  totalAmount: number;
  pdfBase64: string;       // base64-encoded PDF
}

export const sendInvoiceEmail = onCall(
  { secrets: [resendApiKey] },
  async (request) => {
    // Require authenticated user
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Debes estar autenticado.');
    }

    const db = getFirestore();
    const userDoc = await db.collection('users').doc(request.auth.uid).get();
    const userData = userDoc.data();
    if (userData?.role !== 'admin' && userData?.role !== 'superadmin') {
      throw new HttpsError('permission-denied', 'Solo los administradores pueden enviar facturas.');
    }

    const data = request.data as SendInvoiceEmailData;

    // Cross-company check: admin must belong to the requested company, unless super-admin
    if (userData?.role !== 'superadmin' && userData?.companyId !== data.companyId) {
      throw new HttpsError('permission-denied', 'No tienes permiso para enviar facturas de esta empresa.');
    }
    const { companyId, companyName, billingEmail, month, totalMeals, totalAmount, pdfBase64 } = data;

    if (!billingEmail || !pdfBase64) {
      throw new HttpsError('invalid-argument', 'Faltan datos requeridos.');
    }

    const resend = new Resend(resendApiKey.value());
    const [year, monthNum] = month.split('-');
    const monthNames = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
    ];
    const monthLabel = `${monthNames[parseInt(monthNum) - 1]} ${year}`;

    const { error } = await resend.emails.send({
      from: 'Vidana <facturacion@vidana.com.mx>',
      to: [billingEmail],
      subject: `Estado de Cuenta — ${companyName} — ${monthLabel}`,
      html: `
        <h2>Estado de Cuenta — ${monthLabel}</h2>
        <p>Estimado equipo de <strong>${escapeHtml(companyName)}</strong>,</p>
        <p>Adjuntamos el estado de cuenta del mes de <strong>${monthLabel}</strong>.</p>
        <table cellpadding="6" style="border-collapse:collapse;">
          <tr><td><strong>Empresa:</strong></td><td>${escapeHtml(companyName)}</td></tr>
          <tr><td><strong>Período:</strong></td><td>${monthLabel}</td></tr>
          <tr><td><strong>Total comidas:</strong></td><td>${totalMeals}</td></tr>
          <tr><td><strong>Monto total:</strong></td><td>$${totalAmount.toFixed(2)} MXN</td></tr>
        </table>
        <p>Para cualquier aclaración, contáctenos en <a href="mailto:admin@vidana.com.mx">admin@vidana.com.mx</a>.</p>
        <p>Atentamente,<br/>Vidana</p>
      `,
      attachments: [
        {
          filename: `estado-cuenta-${companyName.toLowerCase().replace(/\s+/g, '-')}-${month}.pdf`,
          content: pdfBase64,
          content_type: 'application/pdf',
        },
      ],
    });

    if (error) {
      console.error('Resend error:', error);
      throw new HttpsError('internal', 'Error al enviar el correo. Intenta de nuevo.');
    }

    // Update billingStatus in Firestore
    await db.collection('companies').doc(companyId).update({
      [`billingStatus.${month}`]: 'enviado',
    });

    return { success: true };
  }
);

// --- Password Reset ---

const APP_URL = 'https://vidana.com.mx';

function buildPasswordResetEmailHtml(resetUrl: string): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;">
        <!-- Header gradient bar -->
        <tr><td style="background:linear-gradient(135deg,#2563eb 0%,#3730a3 100%);height:8px;border-radius:12px 12px 0 0;"></td></tr>
        <!-- Card -->
        <tr><td style="background-color:#ffffff;padding:40px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Logo -->
          <div style="text-align:center;margin-bottom:32px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="160" height="53" style="display:inline-block;width:160px;height:auto;" />
          </div>
          <!-- Heading -->
          <h1 style="margin:0 0 8px;font-size:22px;font-weight:600;color:#111827;text-align:center;">Restablecer contraseña</h1>
          <p style="margin:0 0 24px;font-size:14px;color:#6b7280;text-align:center;">Recibimos una solicitud para restablecer tu contraseña.</p>
          <!-- CTA Button -->
          <div style="text-align:center;margin-bottom:24px;">
            <a href="${resetUrl}" style="display:inline-block;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:14px 40px;border-radius:8px;">
              Restablecer Contraseña
            </a>
          </div>
          <!-- Fallback link -->
          <p style="margin:0 0 24px;font-size:12px;color:#9ca3af;text-align:center;word-break:break-all;">
            Si el botón no funciona, copia y pega este enlace en tu navegador:<br/>
            <a href="${resetUrl}" style="color:#2563eb;">${resetUrl}</a>
          </p>
          <!-- Divider -->
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
          <!-- Security note -->
          <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">
            Si no solicitaste este cambio, puedes ignorar este correo.<br/>Tu contraseña no será modificada.
          </p>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Gestión de comedores empresariales · Vidana</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// --- Contact Form ---

function buildContactEmailHtml(data: { name: string; email: string; phone: string; company: string; message: string }): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;">
        <!-- Header gradient bar -->
        <tr><td style="background:linear-gradient(135deg,#2563eb 0%,#3730a3 100%);height:8px;border-radius:12px 12px 0 0;"></td></tr>
        <!-- Card -->
        <tr><td style="background-color:#ffffff;padding:40px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Logo -->
          <div style="text-align:center;margin-bottom:32px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="160" height="53" style="display:inline-block;width:160px;height:auto;" />
          </div>
          <!-- Heading -->
          <h1 style="margin:0 0 8px;font-size:22px;font-weight:600;color:#111827;text-align:center;">Nuevo Contacto</h1>
          <p style="margin:0 0 24px;font-size:14px;color:#6b7280;text-align:center;">Se recibió una solicitud desde el formulario de contacto.</p>
          <!-- Contact info table -->
          <table width="100%" cellpadding="8" cellspacing="0" style="border-collapse:collapse;font-size:14px;color:#374151;">
            <tr style="border-bottom:1px solid #e5e7eb;">
              <td style="font-weight:600;color:#111827;width:100px;">Nombre</td>
              <td>${escapeHtml(data.name)}</td>
            </tr>
            <tr style="border-bottom:1px solid #e5e7eb;">
              <td style="font-weight:600;color:#111827;">Email</td>
              <td><a href="mailto:${encodeURIComponent(data.email)}" style="color:#2563eb;text-decoration:none;">${escapeHtml(data.email)}</a></td>
            </tr>
            <tr style="border-bottom:1px solid #e5e7eb;">
              <td style="font-weight:600;color:#111827;">Teléfono</td>
              <td>${escapeHtml(data.phone || '—')}</td>
            </tr>
            <tr style="border-bottom:1px solid #e5e7eb;">
              <td style="font-weight:600;color:#111827;">Empresa</td>
              <td>${escapeHtml(data.company || '—')}</td>
            </tr>
            <tr>
              <td style="font-weight:600;color:#111827;vertical-align:top;padding-top:12px;">Mensaje</td>
              <td style="padding-top:12px;white-space:pre-wrap;">${escapeHtml(data.message)}</td>
            </tr>
          </table>
          <!-- Divider -->
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
          <!-- Reply CTA -->
          <div style="text-align:center;">
            <a href="mailto:${encodeURIComponent(data.email)}" style="display:inline-block;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 32px;border-radius:8px;">
              Responder a ${escapeHtml(data.name)}
            </a>
          </div>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Formulario de contacto · vidana.com.mx</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export const sendContactForm = onCall(
  { secrets: [resendApiKey] },
  async (request) => {
    const { name, email, phone, company, message } = request.data as {
      name?: string;
      email?: string;
      phone?: string;
      company?: string;
      message?: string;
    };

    if (!name || !email || !message) {
      throw new HttpsError('invalid-argument', 'Nombre, email y mensaje son requeridos.');
    }

    const db = getFirestore();

    // Rate limit by IP: max 5 submissions per hour from any single IP
    const callerIp = request.rawRequest?.ip ?? request.rawRequest?.headers?.['x-forwarded-for']?.toString().split(',')[0]?.trim() ?? 'unknown';
    if (callerIp !== 'unknown') {
      const ipKey = callerIp.replace(/[^a-zA-Z0-9.:]/g, '_');
      const ipRef = db.collection('contactFormRequests').doc(`ip_${ipKey}`);
      const ipDoc = await ipRef.get();
      if (ipDoc.exists) {
        const data = ipDoc.data();
        const lastReq = data?.timestamp?.toDate();
        const count = data?.count ?? 0;
        if (lastReq && Date.now() - lastReq.getTime() < 3600_000 && count >= 5) {
          throw new HttpsError('resource-exhausted', 'Demasiadas solicitudes. Intenta de nuevo más tarde.');
        }
      }
    }

    // Rate limit by email: max 3 submissions per hour from same email
    const rateLimitKey = email.trim().toLowerCase();
    const rateLimitRef = db.collection('contactFormRequests').doc(rateLimitKey);
    const rateLimitDoc = await rateLimitRef.get();

    if (rateLimitDoc.exists) {
      const data = rateLimitDoc.data();
      const lastRequest = data?.timestamp?.toDate();
      const count = data?.count ?? 0;
      if (lastRequest && Date.now() - lastRequest.getTime() < 3600_000 && count >= 3) {
        throw new HttpsError(
          'resource-exhausted',
          'Demasiadas solicitudes. Intenta de nuevo más tarde.'
        );
      }
    }

    // Basic email format validation + prevent header injection
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim()) || /[\r\n]/.test(email)) {
      throw new HttpsError('invalid-argument', 'Email inválido.');
    }

    // Limit input lengths to prevent abuse
    if (name.length > 200 || email.length > 200 || (phone && phone.length > 50) ||
        (company && company.length > 200) || message.length > 5000) {
      throw new HttpsError('invalid-argument', 'Datos exceden el límite permitido.');
    }

    const resend = new Resend(resendApiKey.value());
    const { error } = await resend.emails.send({
      from: 'Vidana <no-reply@vidana.com.mx>',
      to: ['andres@vidana.com.mx', 'santiago@vidana.com.mx'],
      reply_to: email.trim(),
      subject: `Nuevo contacto: ${name.replace(/[\r\n]/g, '')} — ${(company || 'Sin empresa').replace(/[\r\n]/g, '')}`,
      html: buildContactEmailHtml({
        name: name.trim(),
        email: email.trim(),
        phone: phone?.trim() || '',
        company: company?.trim() || '',
        message: message.trim(),
      }),
    });

    if (error) {
      console.error('[sendContactForm] Resend error:', JSON.stringify(error));
      throw new HttpsError('internal', 'Error al enviar el mensaje. Intenta de nuevo.');
    }

    // Update rate limit counters (email + IP)
    const rateLimitData = rateLimitDoc.exists ? rateLimitDoc.data() : null;
    const lastReq = rateLimitData?.timestamp?.toDate();
    const withinWindow = lastReq && Date.now() - lastReq.getTime() < 3600_000;

    const batch = db.batch();
    batch.set(rateLimitRef, {
      timestamp: FieldValue.serverTimestamp(),
      count: withinWindow ? (rateLimitData?.count ?? 0) + 1 : 1,
    });
    if (callerIp !== 'unknown') {
      const ipKey = callerIp.replace(/[^a-zA-Z0-9.:]/g, '_');
      const ipRef = db.collection('contactFormRequests').doc(`ip_${ipKey}`);
      const ipDoc = await ipRef.get();
      const ipData = ipDoc.exists ? ipDoc.data() : null;
      const ipLastReq = ipData?.timestamp?.toDate();
      const ipWithinWindow = ipLastReq && Date.now() - ipLastReq.getTime() < 3600_000;
      batch.set(ipRef, {
        timestamp: FieldValue.serverTimestamp(),
        count: ipWithinWindow ? (ipData?.count ?? 0) + 1 : 1,
      });
    }
    await batch.commit();

    return { success: true };
  }
);

// --- Password Reset ---

export const sendPasswordReset = onCall(
  { secrets: [resendApiKey] },
  async (request) => {
    console.log('[sendPasswordReset] Function invoked');
    const { email } = request.data as { email?: string };

    if (!email || typeof email !== 'string') {
      throw new HttpsError('invalid-argument', 'Se requiere un email válido.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    console.log('[sendPasswordReset] Processing request');

    // Rate limit: 1 request per 60 seconds per email
    const db = getFirestore();
    const rateLimitRef = db.collection('passwordResetRequests').doc(normalizedEmail);
    const rateLimitDoc = await rateLimitRef.get();

    if (rateLimitDoc.exists) {
      const lastRequest = rateLimitDoc.data()?.timestamp?.toDate();
      if (lastRequest && Date.now() - lastRequest.getTime() < 60_000) {
        console.log('[sendPasswordReset] Rate limited');
        throw new HttpsError(
          'resource-exhausted',
          'Ya se envió un correo recientemente. Espera un minuto antes de intentar de nuevo.'
        );
      }
    }

    // Generate the reset link via Firebase Admin
    console.log('[sendPasswordReset] Generating reset link...');
    const auth = getAuth();
    let firebaseResetLink: string;
    try {
      firebaseResetLink = await auth.generatePasswordResetLink(normalizedEmail, {
        url: `${APP_URL}/login`,
      });
      console.log('[sendPasswordReset] Reset link generated successfully');
    } catch (err: any) {
      // Don't reveal whether the email exists or not
      console.error('[sendPasswordReset] generatePasswordResetLink error:', err.code, err.message);
      // Still return success to prevent email enumeration
      return { success: true };
    }

    // Extract oobCode from Firebase's link and build our own URL
    const url = new URL(firebaseResetLink);
    const oobCode = url.searchParams.get('oobCode');

    if (!oobCode) {
      console.error('[sendPasswordReset] No oobCode found in link:', firebaseResetLink);
      throw new HttpsError('internal', 'Error al generar el enlace de restablecimiento.');
    }

    const resetUrl = `${APP_URL}/reset-password?oobCode=${oobCode}`;
    console.log('[sendPasswordReset] Sending email via Resend...');

    // Send branded email via Resend
    const resend = new Resend(resendApiKey.value());
    const { error } = await resend.emails.send({
      from: 'Vidana <no-reply@vidana.com.mx>',
      to: [normalizedEmail],
      subject: 'Restablecer tu contraseña — Vidana',
      html: buildPasswordResetEmailHtml(resetUrl),
    });

    if (error) {
      console.error('[sendPasswordReset] Resend error:', JSON.stringify(error));
      throw new HttpsError('internal', 'Error al enviar el correo. Intenta de nuevo.');
    }

    console.log('[sendPasswordReset] Email sent successfully');

    // Update rate limit
    await rateLimitRef.set({ timestamp: FieldValue.serverTimestamp() });

    return { success: true };
  }
);

// --- Order Confirmation Email (Firestore onCreate) ---

function buildOrderConfirmationHtml(data: {
  orderNumber: string;
  companyName: string;
  orderType: string;
  scheduledFor: string | null;
  items: Array<{ name: string; quantity: number; price: number }>;
  paymentMethod: string;
  total: number;
  customerNote?: string;
}): string {
  const orderTypeBadge = data.orderType === 'takeout'
    ? '<span style="display:inline-block;background-color:#fef3c7;color:#92400e;font-size:13px;font-weight:600;padding:6px 14px;border-radius:20px;">Para llevar</span>'
    : '<span style="display:inline-block;background-color:#dbeafe;color:#1e40af;font-size:13px;font-weight:600;padding:6px 14px;border-radius:20px;">Comer aquí</span>';

  const timeDisplay = data.scheduledFor
    ? `<p style="margin:0 0 4px;font-size:14px;color:#6b7280;">Programado para:</p><p style="margin:0;font-size:16px;font-weight:600;color:#111827;">${escapeHtml(data.scheduledFor)}</p>`
    : '<p style="margin:0;font-size:14px;color:#6b7280;">Lo antes posible</p>';

  const itemsRows = data.items.map((item) =>
    `<tr style="border-bottom:1px solid #e5e7eb;">
      <td style="padding:10px 0;font-size:14px;color:#374151;">${escapeHtml(item.name)}</td>
      <td style="padding:10px 8px;font-size:14px;color:#374151;text-align:center;">${item.quantity}</td>
      <td style="padding:10px 0;font-size:14px;color:#374151;text-align:right;">$${(item.price * item.quantity).toFixed(2)}</td>
    </tr>`
  ).join('');

  const noteSection = data.customerNote
    ? `<div style="margin-top:16px;padding:12px;background-color:#f9fafb;border-radius:8px;border:1px solid #e5e7eb;">
        <p style="margin:0 0 4px;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;">Nota</p>
        <p style="margin:0;font-size:14px;color:#374151;">${escapeHtml(data.customerNote)}</p>
      </div>`
    : '';

  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;">
        <!-- Header gradient bar -->
        <tr><td style="background:linear-gradient(135deg,#2563eb 0%,#3730a3 100%);height:8px;border-radius:12px 12px 0 0;"></td></tr>
        <!-- Card -->
        <tr><td style="background-color:#ffffff;padding:40px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Logo -->
          <div style="text-align:center;margin-bottom:32px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="160" height="53" style="display:inline-block;width:160px;height:auto;" />
          </div>
          <!-- Heading -->
          <h1 style="margin:0 0 8px;font-size:22px;font-weight:600;color:#111827;text-align:center;">Tu orden ha sido recibida</h1>
          <p style="margin:0 0 24px;font-size:14px;color:#6b7280;text-align:center;">${escapeHtml(data.companyName)}</p>
          <!-- Order number -->
          <div style="text-align:center;margin-bottom:20px;">
            <p style="margin:0 0 4px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;">Número de orden</p>
            <p style="margin:0;font-size:32px;font-weight:700;color:#111827;">#${escapeHtml(data.orderNumber)}</p>
          </div>
          <!-- Order type badge -->
          <div style="text-align:center;margin-bottom:20px;">
            ${orderTypeBadge}
          </div>
          <!-- Scheduled time -->
          <div style="text-align:center;margin-bottom:24px;">
            ${timeDisplay}
          </div>
          <!-- Divider -->
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:0 0 16px;" />
          <!-- Items table -->
          <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr style="border-bottom:2px solid #e5e7eb;">
              <td style="padding:8px 0;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;">Artículo</td>
              <td style="padding:8px;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;text-align:center;">Cant.</td>
              <td style="padding:8px 0;font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;text-align:right;">Precio</td>
            </tr>
            ${itemsRows}
          </table>
          ${noteSection}
          <!-- Payment method -->
          <div style="margin-top:16px;padding:12px 0;border-top:1px solid #e5e7eb;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="font-size:14px;color:#6b7280;">Método de pago</td>
                <td style="font-size:14px;color:#374151;text-align:right;">${escapeHtml(data.paymentMethod)}</td>
              </tr>
            </table>
          </div>
          <!-- Total -->
          <div style="padding:12px 0;border-top:2px solid #111827;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="font-size:16px;font-weight:700;color:#111827;">Total</td>
                <td style="font-size:16px;font-weight:700;color:#111827;text-align:right;">$${data.total.toFixed(2)} MXN</td>
              </tr>
            </table>
          </div>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Vidana — Buen provecho</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export const sendOrderConfirmation = onDocumentCreated(
  {
    document: 'companies/{companyId}/consumptions/{consumptionId}',
    secrets: [resendApiKey],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    if (data.source !== 'portal' || !data.customerEmail) return;

    const companyId = event.params.companyId;

    // Fetch company name
    const companyDoc = await getFirestore().doc(`companies/${companyId}`).get();
    const companyName = companyDoc.data()?.name || 'Vidana';

    const orderNumber = data.orderNumber?.toString() || event.params.consumptionId;
    const orderType = data.orderType || 'dineIn';
    const scheduledFor = data.scheduledFor
      ? new Date(data.scheduledFor.toDate ? data.scheduledFor.toDate() : data.scheduledFor).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
      : null;

    const items: Array<{ name: string; quantity: number; price: number }> = (data.items || []).map((item: any) => ({
      name: item.name || '',
      quantity: item.quantity || 1,
      price: item.price || 0,
    }));

    const paymentMethod = data.paymentMethod || 'No especificado';
    const total = typeof data.total === 'number' ? data.total : items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const customerNote = data.customerNote || '';

    const html = buildOrderConfirmationHtml({
      orderNumber,
      companyName,
      orderType,
      scheduledFor,
      items,
      paymentMethod,
      total,
      customerNote: customerNote || undefined,
    });

    const resend = new Resend(resendApiKey.value());
    const { error } = await resend.emails.send({
      from: 'Vidana <no-reply@vidana.com.mx>',
      to: [data.customerEmail],
      subject: `Tu orden #${orderNumber} en ${companyName}`,
      html,
    });

    if (error) {
      console.error('[sendOrderConfirmation] Resend error:', JSON.stringify(error));
    }
  }
);

// --- Order Ready Email (Firestore onUpdate) ---

function buildOrderReadyHtml(orderNumber: string): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;">
        <!-- Header gradient bar -->
        <tr><td style="background:linear-gradient(135deg,#2563eb 0%,#3730a3 100%);height:8px;border-radius:12px 12px 0 0;"></td></tr>
        <!-- Card -->
        <tr><td style="background-color:#ffffff;padding:40px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Logo -->
          <div style="text-align:center;margin-bottom:32px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="160" height="53" style="display:inline-block;width:160px;height:auto;" />
          </div>
          <!-- Heading -->
          <h1 style="margin:0 0 8px;font-size:22px;font-weight:600;color:#111827;text-align:center;">Tu orden está lista para recoger</h1>
          <!-- Order number -->
          <div style="text-align:center;margin:24px 0;">
            <p style="margin:0 0 4px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;">Número de orden</p>
            <p style="margin:0;font-size:32px;font-weight:700;color:#111827;">#${escapeHtml(orderNumber)}</p>
          </div>
          <!-- CTA -->
          <div style="text-align:center;margin:24px 0;padding:20px;background-color:#f0fdf4;border-radius:12px;border:1px solid #bbf7d0;">
            <p style="margin:0;font-size:16px;font-weight:600;color:#166534;">Acércate al mostrador</p>
          </div>
          <!-- Divider -->
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
          <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">Gracias por tu preferencia.</p>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Vidana — Buen provecho</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export const sendOrderReady = onDocumentUpdated(
  {
    document: 'companies/{companyId}/consumptions/{consumptionId}',
    secrets: [resendApiKey],
  },
  async (event) => {
    const change = event.data;
    if (!change) return;

    const before = change.before.data();
    const after = change.after.data();

    if (after.source !== 'portal' || !after.customerEmail) return;
    if (before.status === after.status || before.status !== 'pending' || after.status !== 'completed') return;

    const orderNumber = after.orderNumber?.toString() || event.params.consumptionId;

    const resend = new Resend(resendApiKey.value());
    const { error } = await resend.emails.send({
      from: 'Vidana <no-reply@vidana.com.mx>',
      to: [after.customerEmail],
      subject: `¡Tu orden #${orderNumber} está lista!`,
      html: buildOrderReadyHtml(orderNumber),
    });

    if (error) {
      console.error('[sendOrderReady] Resend error:', JSON.stringify(error));
    }
  }
);

// --- Purchase Request Notifications ---

function buildProcurementEmailHtml(opts: {
  subject: string;
  bodyHtml: string;
}): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 0;">
    <tr><td align="center">
      <table width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;">
        <!-- Header gradient bar -->
        <tr><td style="background:linear-gradient(135deg,#2563eb 0%,#3730a3 100%);height:8px;border-radius:12px 12px 0 0;"></td></tr>
        <!-- Card -->
        <tr><td style="background-color:#ffffff;padding:40px 32px 32px;border-radius:0 0 12px 12px;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Logo -->
          <div style="text-align:center;margin-bottom:32px;">
            <img src="https://vidana.com.mx/logos/logo.png" alt="Vidana" width="160" height="53" style="display:inline-block;width:160px;height:auto;" />
          </div>
          <!-- Content -->
          ${opts.bodyHtml}
          <!-- CTA Button -->
          <div style="text-align:center;margin:24px 0;">
            <a href="${APP_URL}/compras" style="display:inline-block;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:14px 40px;border-radius:8px;">
              Ver en Vidana
            </a>
          </div>
          <!-- Divider -->
          <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;" />
          <!-- Footer note -->
          <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">
            Este correo fue enviado automáticamente por el sistema de compras de Vidana.
          </p>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 0;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9ca3af;">Gestión de comedores empresariales · Vidana</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function getApproversByStep(db: ReturnType<typeof getFirestore>, companyId: string, step: string): Promise<{ email: string; name: string; uid: string }[]> {
  // Read approvers from the company document's approvers map
  const companyDoc = await db.collection('companies').doc(companyId).get();
  if (!companyDoc.exists) {
    console.error(`[procurement] Company doc ${companyId} does not exist!`);
    return [];
  }
  const approvers = companyDoc.data()?.approvers ?? {};
  console.log(`[procurement] Company ${companyId} approvers keys:`, Object.keys(approvers));
  const list: { uid: string; email: string; name: string }[] = approvers[step] ?? [];
  return list.filter(a => !!a.email);
}

async function sendBulkEmail(resend: InstanceType<typeof Resend>, recipients: { email: string; name: string }[], subject: string, html: string): Promise<void> {
  console.log(`[procurement] Sending "${subject}" to ${recipients.map(r => r.email).join(', ')}`);
  const results = await Promise.all(recipients.map(r =>
    resend.emails.send({
      from: 'Vidana Compras <compras@vidana.com.mx>',
      to: [r.email],
      subject,
      html,
    }).then(res => {
      console.log(`[procurement] ✓ Email sent to ${r.email}:`, JSON.stringify(res));
      return res;
    }).catch(err => {
      console.error(`[procurement] ✗ Failed to send to ${r.email}:`, err);
      return null;
    })
  ));
  console.log(`[procurement] Bulk send complete: ${results.filter(r => r !== null).length}/${recipients.length} succeeded`);
}

export const onPurchaseRequestWrite = onDocumentWritten(
  { document: 'companies/{companyId}/purchaseRequests/{prId}', secrets: [resendApiKey] },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after) { console.log('[procurement] Document deleted, ignoring'); return; }
    if (before?.status === after.status) { console.log('[procurement] No status change, ignoring'); return; }

    const companyId = event.params.companyId;
    const prId = event.params.prId;
    const db = getFirestore();
    const resend = new Resend(resendApiKey.value());
    const newStatus: string = after.status;
    console.log(`[procurement] PR ${prId} status changed: ${before?.status ?? 'NEW'} → ${newStatus} (company: ${companyId})`);
    const prTitle: string = escapeHtml(after.title ?? 'Solicitud');
    const prAmount: string = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(after.totalAmount ?? 0);
    const requesterName: string = escapeHtml(after.createdByName ?? '');

    const bodyBase = `
      <h2 style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;text-align:center;">Solicitud de Compra</h2>
      <table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px;color:#374151;margin:16px 0;">
        <tr style="border-bottom:1px solid #e5e7eb;">
          <td style="font-weight:600;width:120px;">Título</td><td>${prTitle}</td>
        </tr>
        <tr style="border-bottom:1px solid #e5e7eb;">
          <td style="font-weight:600;">Monto</td><td>${prAmount}</td>
        </tr>
        <tr>
          <td style="font-weight:600;">Solicitante</td><td>${requesterName}</td>
        </tr>
      </table>`;

    if (newStatus === 'pendiente_coo') {
      const recipients = await getApproversByStep(db, companyId, 'coo');
      console.log(`[procurement] pendiente_coo: found ${recipients.length} COO approvers`, recipients.map(r => r.email));
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Nueva solicitud de compra: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">Se requiere tu aprobación como COO para continuar el proceso.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Nueva solicitud de compra: ${after.title ?? ''}`, html);
        console.log(`[procurement] Email sent to COO approvers`);
      } else {
        console.warn(`[procurement] WARNING: No COO approvers configured for company ${companyId}. Email NOT sent.`);
      }
    }

    if (newStatus === 'pendiente_finanzas') {
      const recipients = await getApproversByStep(db, companyId, 'finanzas');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Solicitud aprobada por COO — revisión de Finanzas: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">El COO ha aprobado esta solicitud. Se requiere tu aprobación de Finanzas.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Revisión Finanzas: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'pendiente_ceo') {
      const recipients = await getApproversByStep(db, companyId, 'ceo');
      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `Solicitud pendiente de tu aprobación (CEO): ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">COO y Finanzas han aprobado esta solicitud. Se requiere tu aprobación final como CEO.</p>`,
        });
        await sendBulkEmail(resend, recipients, `Aprobación CEO requerida: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'pendiente_accionistas') {
      // Read shareholders from company approvers map
      const shareholders = await getApproversByStep(db, companyId, 'accionista');

      if (shareholders.length > 0) {
        // Seed shareholderApprovals with all shareholders set to pending
        const approvalSeeds: Record<string, { name: string; approved: boolean; approvedAt: null }> = {};
        const emailRecipients: { email: string; name: string }[] = [];

        for (const s of shareholders) {
          approvalSeeds[s.uid] = { name: s.name, approved: false, approvedAt: null };
          emailRecipients.push({ email: s.email, name: s.name });
        }

        // Update the document with seeded approvals (only if the map is currently empty)
        const currentApprovals = after.shareholderApprovals ?? {};
        if (Object.keys(currentApprovals).length === 0) {
          await db.collection(`companies/${companyId}/purchaseRequests`).doc(event.params.prId).update({
            shareholderApprovals: approvalSeeds,
          });
        }

        // Send email notifications
        if (emailRecipients.length > 0) {
          const html = buildProcurementEmailHtml({
            subject: `Tu voto es requerido — Solicitud de compra: ${prTitle}`,
            bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">El CEO ha aprobado esta solicitud. Se requiere tu voto como accionista para la aprobación final (se necesita aprobación unánime).</p>`,
          });
          await sendBulkEmail(resend, emailRecipients, `Voto de accionista requerido: ${after.title ?? ''}`, html);
        }
      }
    }

    // A shareholder just voted — notify remaining pending shareholders
    if (newStatus === 'pendiente_accionistas' && before?.status === 'pendiente_accionistas') {
      const allVotes: Record<string, any> = after.shareholderApprovals ?? {};
      const pendingUids = Object.entries(allVotes).filter(([, v]) => !(v as any).approved && (v as any).approvedAt == null).map(([uid]) => uid);
      if (pendingUids.length > 0) {
        const totalVoters = Object.keys(allVotes).length;
        const approvedCount = Object.values(allVotes).filter((v: any) => v.approved).length;
        const html = buildProcurementEmailHtml({
          subject: `Recordatorio de voto — Solicitud: ${prTitle}`,
          bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;">${approvedCount} de ${totalVoters} accionistas han aprobado. Tu voto sigue siendo necesario para la aprobación unánime.</p>`,
        });
        const pendingDocs = await Promise.all(pendingUids.map(uid => db.collection('users').doc(uid).get()));
        const pendingRecipients = pendingDocs
          .filter(d => d.exists)
          .map(d => ({ email: d.data()!.email as string, name: d.data()!.name as string }))
          .filter(u => !!u.email);
        await sendBulkEmail(resend, pendingRecipients, `Voto pendiente: ${after.title ?? ''}`, html);
      }
    }

    if (newStatus === 'aprobado') {
      const [cooUsers, finanzasUsers, ceoUsers, accionistaUsers] = await Promise.all([
        getApproversByStep(db, companyId, 'coo'),
        getApproversByStep(db, companyId, 'finanzas'),
        getApproversByStep(db, companyId, 'ceo'),
        getApproversByStep(db, companyId, 'accionista'),
      ]);
      const creatorDoc = await db.collection('users').doc(after.createdBy).get();
      const creatorRecipient = creatorDoc.exists ? [{ email: creatorDoc.data()!.email as string, name: creatorDoc.data()!.name as string }] : [];
      const allRecipients = [...creatorRecipient, ...cooUsers, ...finanzasUsers, ...ceoUsers, ...accionistaUsers]
        .filter((r, i, arr) => arr.findIndex(x => x.email === r.email) === i);
      const html = buildProcurementEmailHtml({
        subject: `✅ Solicitud aprobada: ${prTitle}`,
        bodyHtml: `${bodyBase}<p style="font-size:14px;color:#374151;margin-top:16px;font-weight:600;text-align:center;color:#15803d;">La solicitud ha sido aprobada por todos. Ya puede ejecutarse.</p>`,
      });
      await sendBulkEmail(resend, allRecipients, `✅ Aprobado: ${after.title ?? ''}`, html);
    }

    if (newStatus === 'rechazado') {
      const rejectedStep: string = after.rejectedStep ?? '';
      const rejectionReason: string = escapeHtml(after.rejectionReason ?? '');
      const rejectedByName: string = escapeHtml(after.rejectedByName ?? '');

      const prevStepRoleMap: Record<string, string> = {
        pendiente_coo: 'creator',
        pendiente_finanzas: 'coo',
        pendiente_ceo: 'finanzas',
        pendiente_accionistas: 'ceo',
      };
      const prevRole = prevStepRoleMap[rejectedStep];
      let recipients: { email: string; name: string }[] = [];

      if (prevRole === 'creator') {
        const creatorDoc = await db.collection('users').doc(after.createdBy).get();
        if (creatorDoc.exists) recipients = [{ email: creatorDoc.data()!.email as string, name: creatorDoc.data()!.name as string }];
      } else if (prevRole) {
        recipients = await getApproversByStep(db, companyId, prevRole);
      }

      if (recipients.length > 0) {
        const html = buildProcurementEmailHtml({
          subject: `❌ Solicitud rechazada: ${prTitle}`,
          bodyHtml: `${bodyBase}
            <div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;padding:14px;margin-top:16px;">
              <p style="margin:0;font-size:14px;font-weight:600;color:#dc2626;">Rechazado por ${rejectedByName}</p>
              <p style="margin:8px 0 0;font-size:14px;color:#374151;">${rejectionReason}</p>
            </div>
            <p style="font-size:14px;color:#374151;margin-top:16px;">Por favor revisa la solicitud, realiza los ajustes necesarios y reenvíala.</p>`,
        });
        await sendBulkEmail(resend, recipients, `❌ Rechazado: ${after.title ?? ''}`, html);
      }
    }
  }
);

// --- Purchase Request Reminder Emails (scheduled daily) ---

export const sendPurchaseReminders = onSchedule(
  { schedule: 'every 24 hours', secrets: [resendApiKey] },
  async () => {
    const db = getFirestore();
    const resend = new Resend(resendApiKey.value());
    const now = Date.now();

    const PENDING_STATUSES = [
      'pendiente_coo',
      'pendiente_finanzas',
      'pendiente_ceo',
      'pendiente_accionistas',
    ];

    for (const status of PENDING_STATUSES) {
      const snap = await db.collectionGroup('purchaseRequests')
        .where('status', '==', status)
        .get();

      for (const docSnap of snap.docs) {
        const pr = docSnap.data();
        const lastChanged = pr.lastStatusChangedAt ? new Date(pr.lastStatusChangedAt).getTime() : 0;
        const elapsedHours = (now - lastChanged) / (1000 * 60 * 60);
        const companyId: string = pr.companyId;
        const remindersSent = pr.remindersSent ?? { day1: false, day2: false, day5: false };

        const shouldSend =
          (elapsedHours >= 24 && !remindersSent.day1) ||
          (elapsedHours >= 48 && !remindersSent.day2) ||
          (elapsedHours >= 120 && !remindersSent.day5);

        if (!shouldSend) continue;

        const roleMap: Record<string, string> = {
          pendiente_coo: 'coo',
          pendiente_finanzas: 'finanzas',
          pendiente_ceo: 'ceo',
          pendiente_accionistas: 'accionista',
        };
        const targetRole = roleMap[status];

        let recipients: { email: string; name: string }[] = [];
        if (status === 'pendiente_accionistas') {
          const votes: Record<string, any> = pr.shareholderApprovals ?? {};
          const pendingUids = Object.entries(votes).filter(([, v]) => !v.approved && v.approvedAt == null).map(([uid]) => uid);
          const docs = await Promise.all(pendingUids.map(uid => db.collection('users').doc(uid).get()));
          recipients = docs.filter(d => d.exists).map(d => ({ email: d.data()!.email as string, name: d.data()!.name as string })).filter(u => !!u.email);
        } else {
          recipients = await getApproversByStep(db, companyId, targetRole);
        }

        if (recipients.length === 0) continue;

        const prTitle = escapeHtml(pr.title ?? 'Solicitud de compra');
        const prAmount = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(pr.totalAmount ?? 0);
        const daysWaiting = Math.floor(elapsedHours / 24);

        const html = buildProcurementEmailHtml({
          subject: `⏰ Recordatorio: solicitud pendiente de aprobación`,
          bodyHtml: `
            <h2 style="margin:0 0 8px;font-size:20px;font-weight:600;color:#111827;text-align:center;">Solicitud pendiente</h2>
            <p style="font-size:14px;color:#374151;text-align:center;margin-bottom:16px;">Tienes una solicitud de compra esperando tu revisión desde hace <strong>${daysWaiting} día${daysWaiting !== 1 ? 's' : ''}</strong>.</p>
            <table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px;color:#374151;margin:0 0 16px;">
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="font-weight:600;width:120px;">Título</td><td>${prTitle}</td>
              </tr>
              <tr style="border-bottom:1px solid #e5e7eb;">
                <td style="font-weight:600;">Monto</td><td>${prAmount}</td>
              </tr>
              <tr>
                <td style="font-weight:600;">Solicitante</td><td>${escapeHtml(pr.createdByName ?? '')}</td>
              </tr>
            </table>`,
        });

        await sendBulkEmail(resend, recipients, `⏰ Recordatorio: ${pr.title ?? 'Solicitud pendiente'}`, html);

        const updatedFlags = { ...remindersSent };
        if (elapsedHours >= 24) updatedFlags.day1 = true;
        if (elapsedHours >= 48) updatedFlags.day2 = true;
        if (elapsedHours >= 120) updatedFlags.day5 = true;

        await docSnap.ref.update({ remindersSent: updatedFlags });
      }
    }
  }
);

// --- Survey Response Rate Limiting (duplicate fingerprint within 24h) ---

export const onSurveyResponseCreate = onDocumentCreated(
  'surveys/{surveyId}/responses/{responseId}',
  async (event) => {
    const data = event.data?.data();
    if (!data?.deviceFingerprint) return; // no fingerprint → allow (backwards compat)

    const db = getFirestore();
    const surveyId = event.params.surveyId;
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    try {
      const dupes = await db
        .collection(`surveys/${surveyId}/responses`)
        .where('deviceFingerprint', '==', data.deviceFingerprint)
        .where('submittedAt', '>', cutoff)
        .get();

      // More than 1 means this is a duplicate — delete the newest one (the one that just triggered)
      if (dupes.size > 1) {
        console.log(`[survey-rate-limit] Duplicate fingerprint in survey ${surveyId}, deleting response ${event.params.responseId}`);
        await event.data?.ref.delete();
      }
    } catch (err) {
      // Index may not exist yet — log but don't block
      console.warn('[survey-rate-limit] Query failed (index may be missing):', err);
    }
  }
);

// ─── Purchase Order — send PDF to supplier with JWT confirm link ──────────────

interface SendPurchaseOrderEmailData {
  purchaseOrderId: string;
  companyId: string;
  pdfBase64: string;
}

interface PurchaseOrderDoc {
  supplierId?: string;
  status?: string;
}

interface SupplierDoc {
  email?: string;
  name?: string;
  contactName?: string;
}

export const sendPurchaseOrderEmail = onCall(
  { secrets: [resendApiKey, poConfirmSecret] },
  async (request) => {
    // Require authenticated user
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Debes estar autenticado.');
    }

    const db = getFirestore();
    const userDoc = await db.collection('users').doc(request.auth.uid).get();
    const userData = userDoc.data();
    const adminRoles = ['admin', 'superadmin', 'coo', 'finanzas', 'ceo', 'accionista'];
    if (!userData?.role || !adminRoles.includes(userData.role)) {
      throw new HttpsError('permission-denied', 'Solo los administradores pueden enviar órdenes de compra.');
    }

    const data = request.data as SendPurchaseOrderEmailData;
    const { purchaseOrderId, companyId, pdfBase64 } = data;

    if (!purchaseOrderId || !companyId || !pdfBase64) {
      throw new HttpsError('invalid-argument', 'Faltan datos requeridos.');
    }

    // Cross-company check: admin must belong to the requested company, unless super-admin
    if (userData.role !== 'superadmin' && userData.companyId !== companyId) {
      throw new HttpsError('permission-denied', 'No tienes permiso para enviar órdenes de esta empresa.');
    }

    const poRef = db.doc(`companies/${companyId}/purchaseOrders/${purchaseOrderId}`);
    const poSnap = await poRef.get();
    if (!poSnap.exists) {
      throw new HttpsError('not-found', 'Orden de compra no encontrada.');
    }
    const po = poSnap.data() as PurchaseOrderDoc | undefined;
    if (!po?.supplierId) {
      throw new HttpsError('failed-precondition', 'La orden no tiene proveedor asociado.');
    }

    const supplierSnap = await db.doc(`suppliers/${po.supplierId}`).get();
    if (!supplierSnap.exists) {
      throw new HttpsError('failed-precondition', 'Proveedor no encontrado.');
    }
    const supplier = supplierSnap.data() as SupplierDoc | undefined;
    if (!supplier?.email) {
      throw new HttpsError('failed-precondition', 'El proveedor no tiene correo configurado.');
    }

    // Sign JWT confirm token (7-day expiry, nonce-bound — see audit #9).
    // jti is persisted as confirmNonce on the PO doc; verification requires equality, and
    // a successful confirm clears the nonce so the same link can't be replayed within TTL.
    // Re-sending regenerates the nonce, instantly invalidating any prior link.
    const nonce = randomUUID();
    const secret = new TextEncoder().encode(poConfirmSecret.value());
    const token = await new SignJWT({ poId: purchaseOrderId, cid: companyId })
      .setProtectedHeader({ alg: 'HS256' })
      .setJti(nonce)
      .setIssuedAt()
      .setExpirationTime('7d')
      .sign(secret);
    const confirmUrl = `https://vidana.com.mx/po-confirm/${token}`;

    const supplierDisplayName = escapeHtml(supplier.contactName || supplier.name || 'Proveedor');

    const resend = new Resend(resendApiKey.value());
    const { error } = await resend.emails.send({
      from: 'Vidana Compras <compras@vidana.com.mx>',
      to: [supplier.email],
      subject: `Orden de Compra #PO-${purchaseOrderId.slice(0, 8)} — Vidana`,
      html: `
        <p>Hola ${supplierDisplayName},</p>
        <p>Adjunto encontrará la orden de compra en PDF.</p>
        <p><a href="${confirmUrl}">Confirmar recepción</a></p>
        <p>Dudas: <a href="mailto:compras@vidana.com.mx">compras@vidana.com.mx</a></p>
        <p>Atentamente,<br/>Vidana</p>
      `,
      attachments: [
        {
          filename: `po-${purchaseOrderId.slice(0, 8)}.pdf`,
          content: pdfBase64,
          content_type: 'application/pdf',
        },
      ],
    });

    if (error) {
      console.error('[sendPurchaseOrderEmail] Resend error:', error);
      throw new HttpsError('internal', 'Error al enviar el correo. Intenta de nuevo.');
    }

    await poRef.update({
      status: 'sent',
      sentAt: new Date().toISOString(),
      sentTo: supplier.email,
      confirmNonce: nonce,
    });

    return { success: true };
  }
);

// ─── Confirm purchase order via magic-link token ──────────────────────────────
// Public HTTPS endpoint called from /po-confirm/[token] landing page.
// Verifies the JWT signed by sendPurchaseOrderEmail, then flips the PO to 'confirmed'.

export const confirmPurchaseOrder = onRequest(
  { secrets: [poConfirmSecret] },
  async (req, res) => {
    // CORS — allow the public confirm page to call this from vidana.com.mx (or anywhere else).
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }

    const token = (req.query.token as string) ?? '';
    if (!token) {
      res.status(400).send('Missing token');
      return;
    }

    try {
      const secret = new TextEncoder().encode(poConfirmSecret.value());
      const { payload } = await jwtVerify(token, secret);
      const poId = payload.poId as string;
      const cid = payload.cid as string;
      const jti = payload.jti as string | undefined;
      if (!poId || !cid || !jti) throw new Error('bad payload');

      const db = getFirestore();
      const ref = db.doc(`companies/${cid}/purchaseOrders/${poId}`);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(404).send('PO not found');
        return;
      }
      const po = snap.data()!;
      if (po.status === 'confirmed') {
        res.json({ ok: true, alreadyConfirmed: true });
        return;
      }
      if (po.status !== 'sent') {
        res.status(409).json({ ok: false, reason: `PO status is ${po.status}` });
        return;
      }
      // Nonce binding (audit #9): require token jti to match the live nonce on the
      // PO doc. Mismatch = stale or revoked link, treat like a bad signature.
      if (!po.confirmNonce || po.confirmNonce !== jti) {
        throw new Error('nonce mismatch');
      }
      await ref.update({
        status: 'confirmed',
        confirmedAt: new Date().toISOString(),
        confirmNonce: FieldValue.delete(),
      });
      res.json({ ok: true });
    } catch (e) {
      console.error('[confirmPurchaseOrder]', e);
      res.status(401).send('Invalid or expired token');
    }
  }
);

// ─── CRM: sync closed_won prospect → company reverse-link ────────────────────
// When a prospect transitions to closed_won and has a linkedCompanyId, write
// prospectId back to companies/{linkedCompanyId}. This is done server-side
// because /companies requires isUserAdmin (strict role === 'admin') in
// Firestore rules, while the CRM is accessible to isAdminLevel roles (coo,
// ceo, finanzas, accionista). A Cloud Function runs as admin and bypasses
// client-facing rules entirely.
export const onProspectStageWin = onDocumentUpdated(
  'prospects/{prospectId}',
  async (event) => {
    const before = event.data?.before.data();
    const after  = event.data?.after.data();
    if (!before || !after) return;

    const becameWon = before.stage !== 'closed_won' && after.stage === 'closed_won';
    if (!becameWon || !after.linkedCompanyId) return;

    const prospectId = event.params.prospectId;
    try {
      await getFirestore()
        .doc(`companies/${after.linkedCompanyId}`)
        .update({ prospectId });
      console.log(`[onProspectStageWin] Linked prospect ${prospectId} → company ${after.linkedCompanyId}`);
    } catch (e) {
      // Non-fatal: the prospect is already closed_won; the reverse-link is
      // a convenience pointer, not a critical write.
      console.error(`[onProspectStageWin] Failed to update company ${after.linkedCompanyId}:`, e);
    }
  },
);
