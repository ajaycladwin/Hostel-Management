const nodemailer = require('nodemailer');

/**
 * Validate standard email format
 */
function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function safeProviderError(value, to) {
  let message = String(value || 'SMTP delivery failed.');
  for (const secret of [process.env.SMTP_PASS, process.env.SMTP_USER, to].filter(Boolean)) {
    const escaped = String(secret).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    message = message.replace(new RegExp(escaped, 'gi'), '[redacted]');
  }
  return message.slice(0, 500);
}

/**
 * Build Nodemailer transporter based on environment configuration
 */
function getTransporter() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  const port = parseInt(process.env.SMTP_PORT, 10) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    // Useful for testing or self-signed certs in test environments
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production'
    }
  });
}

/**
 * Common HTML email layout wrapper
 */
function buildHtmlLayout(content, headerTitle = 'HostelPro Notification') {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${headerTitle}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 20px; color: #1e293b; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05); }
    .header { background: #4f46e5; padding: 24px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
    .content { padding: 32px 24px; line-height: 1.6; font-size: 15px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; }
    .badge-info { background: #e0e7ff; color: #4338ca; }
    .badge-success { background: #dcfce7; color: #15803d; }
    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; }
    .card-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 14px; }
    .card-row:last-child { margin-bottom: 0; }
    .label { color: #64748b; font-weight: 500; }
    .value { font-weight: 600; color: #0f172a; }
    .footer { background: #f1f5f9; padding: 20px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>HostelPro</h1>
      <p style="margin: 4px 0 0 0; opacity: 0.9; font-size: 14px;">${escapeHtml(headerTitle)}</p>
    </div>
    <div class="content">
      ${content}
    </div>
    <div class="footer">
      <p style="margin: 0;">This is an automated notification from HostelPro Management System.</p>
      <p style="margin: 4px 0 0 0;">Please do not reply directly to this email.</p>
    </div>
  </div>
</body>
</html>
  `.trim();
}

/**
 * Reusable Templates for all required events
 */
const templates = {
  // 1. New Bill Created
  billCreated: (data) => {
    const { name, amount, dueDate, billId, roomFee, utilityFee, lateFee } = data;
    const dueFormatted = dueDate ? new Date(dueDate).toLocaleDateString() : 'N/A';
    const text = `Hello ${name || 'Resident'},\n\nA new bill of INR ${amount} has been generated for your room. Due Date: ${dueFormatted}.\n\nPlease log in to your HostelPro portal to review details and complete payment.\n\nThank you,\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>A new hostel bill has been generated and is now due for payment.</p>
      <div class="card">
        <div class="card-row"><span class="label">Bill ID:</span><span class="value">#${billId || 'N/A'}</span></div>
        <div class="card-row"><span class="label">Total Amount Due:</span><span class="value" style="color: #4f46e5; font-size: 16px;">INR ${Number(amount).toFixed(2)}</span></div>
        <div class="card-row"><span class="label">Due Date:</span><span class="value">${dueFormatted}</span></div>
        ${roomFee ? `<div class="card-row"><span class="label">Room Fee:</span><span class="value">INR ${Number(roomFee).toFixed(2)}</span></div>` : ''}
        ${utilityFee ? `<div class="card-row"><span class="label">Utility Fee:</span><span class="value">INR ${Number(utilityFee).toFixed(2)}</span></div>` : ''}
        ${lateFee ? `<div class="card-row"><span class="label">Late Fee:</span><span class="value">INR ${Number(lateFee).toFixed(2)}</span></div>` : ''}
      </div>
      <p>Please log in to your resident portal to make your payment securely.</p>
    `, 'New Bill Notification');
    return { subject: `HostelPro - New Bill Generated (INR ${Number(amount).toFixed(2)})`, text, html };
  },

  billDueReminder: (data) => {
    const { name, amount, dueDate, billId } = data;
    const dueFormatted = dueDate ? new Date(dueDate).toLocaleDateString() : 'soon';
    const safeName = name || 'Resident';
    const text = `Hello ${name || 'Resident'},\\n\\nBill #${billId || 'N/A'} has an outstanding balance of ₹${Number(amount || 0).toFixed(2)} due on ${dueFormatted}.\\nPlease log in to your HostelPro portal to review your bill.`;
    const html = buildHtmlLayout(`<p>Hello <strong>${safeName}</strong>,</p><p>This is a reminder that a bill balance is due soon.</p><div class="card"><div class="card-row"><span class="label">Bill:</span><span class="value">#${billId || 'N/A'}</span></div><div class="card-row"><span class="label">Outstanding amount:</span><span class="value">₹${Number(amount || 0).toFixed(2)}</span></div><div class="card-row"><span class="label">Due date:</span><span class="value">${dueFormatted}</span></div></div><p>Please review the bill in your resident portal.</p>`, 'Upcoming Bill Due Reminder');
    return { subject: `HostelPro Reminder: Bill #${billId || ''} due ${dueFormatted}`, text, html };
  },

  // 2. Academic Payment Record Created
  paymentRecorded: (data) => {
    const { name, amount, billId, paymentId, paymentMethod = 'Academic simulation', paidAt = new Date() } = data;
    const dateFormatted = new Date(paidAt).toLocaleString();
    const text = `Hello ${name || 'Resident'},\n\nA payment record of INR ${amount} was created for Bill #${billId} in the academic payment simulation.\nTransaction reference: ${paymentId}\nMethod: ${paymentMethod}\nDate: ${dateFormatted}\n\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p style="color: #15803d; font-weight: 600;">Your payment record was created in the academic simulation.</p>
      <div class="card">
        <div class="card-row"><span class="label">Amount Paid:</span><span class="value" style="color: #15803d; font-size: 16px;">INR ${Number(amount).toFixed(2)}</span></div>
        <div class="card-row"><span class="label">Transaction Reference:</span><span class="value">${paymentId || 'Recorded'}</span></div>
        <div class="card-row"><span class="label">Payment Method:</span><span class="value">${paymentMethod}</span></div>
        <div class="card-row"><span class="label">Recorded At:</span><span class="value">${dateFormatted}</span></div>
        ${billId ? `<div class="card-row"><span class="label">Associated Bill:</span><span class="value">#${billId}</span></div>` : ''}
      </div>
      <p>Your payment record and receipt are now available in your portal.</p>
    `, 'Payment Receipt & Confirmation');
    return { subject: `HostelPro - Payment Confirmation (INR ${Number(amount).toFixed(2)})`, text, html };
  },

  // 3. Payment Plan Created
  paymentPlanCreated: (data) => {
    const { name, totalAmount, installmentsCount, installmentAmount, firstDueDate } = data;
    const dueFormatted = firstDueDate ? new Date(firstDueDate).toLocaleDateString() : 'N/A';
    const text = `Hello ${name || 'Resident'},\n\nA flexible payment plan has been configured for your outstanding bill.\nTotal Covered: INR ${totalAmount}\nInstallments: ${installmentsCount} x INR ${installmentAmount}\nFirst Due Date: ${dueFormatted}\n\nPlease check your portal to view the full installment schedule.\n\nThank you,\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>An installment payment plan has been set up for your hostel bill.</p>
      <div class="card">
        <div class="card-row"><span class="label">Total Plan Amount:</span><span class="value">INR ${Number(totalAmount).toFixed(2)}</span></div>
        <div class="card-row"><span class="label">Number of Installments:</span><span class="value">${installmentsCount}</span></div>
        <div class="card-row"><span class="label">Amount Per Installment:</span><span class="value" style="color: #4f46e5;">INR ${Number(installmentAmount).toFixed(2)}</span></div>
        <div class="card-row"><span class="label">First Due Date:</span><span class="value">${dueFormatted}</span></div>
      </div>
      <p>You can pay individual installments directly through your portal.</p>
    `, 'Payment Plan Setup');
    return { subject: `HostelPro - Payment Plan Created (INR ${Number(totalAmount).toFixed(2)})`, text, html };
  },

  // 4. Installment Due Reminder
  installmentReminder: (data) => {
    const { name, installmentNumber, amount, dueDate, planId } = data;
    const dueFormatted = dueDate ? new Date(dueDate).toLocaleDateString() : 'N/A';
    const text = `Hello ${name || 'Resident'},\n\nThis is a friendly reminder that Installment #${installmentNumber} of INR ${amount} is due on ${dueFormatted}.\n\nPlease pay on time to keep your account current.\n\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>This is a reminder that an upcoming installment is due soon.</p>
      <div class="card">
        <div class="card-row"><span class="label">Installment:</span><span class="value">#${installmentNumber}</span></div>
        <div class="card-row"><span class="label">Amount Due:</span><span class="value" style="color: #4f46e5; font-size: 16px;">INR ${Number(amount).toFixed(2)}</span></div>
        <div class="card-row"><span class="label">Due Date:</span><span class="value">${dueFormatted}</span></div>
      </div>
      <p>Log in to your portal to pay this installment.</p>
    `, 'Installment Due Reminder');
    return { subject: `HostelPro Reminder: Installment #${installmentNumber} Due on ${dueFormatted}`, text, html };
  },

  // 5. Maintenance Request Submitted
  maintenanceSubmitted: (data) => {
    const { name, title, description, category, roomNumber } = data;
    const text = `Hello ${name || 'Resident'},\n\nYour maintenance request "${title}" for Room ${roomNumber || 'N/A'} has been submitted and is currently Pending review.\n\nDetails: ${description || 'N/A'}\n\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>Your maintenance request has been submitted to the facilities team.</p>
      <div class="card">
        <div class="card-row"><span class="label">Issue Title:</span><span class="value">${title}</span></div>
        <div class="card-row"><span class="label">Room:</span><span class="value">${roomNumber || 'N/A'}</span></div>
        <div class="card-row"><span class="label">Category:</span><span class="value">${category || 'General'}</span></div>
        <div class="card-row"><span class="label">Status:</span><span class="value" style="color: #d97706;">Pending</span></div>
      </div>
      <p>Our maintenance staff will review your request shortly.</p>
    `, 'Maintenance Request Received');
    return { subject: `HostelPro - Maintenance Request Submitted: ${title}`, text, html };
  },

  // 6. Maintenance Status Changed
  maintenanceStatusUpdated: (data) => {
    const { name, title, status, roomNumber, notes } = data;
    const text = `Hello ${name || 'Resident'},\n\nYour maintenance request "${title}" status has been updated to "${status}".\n${notes ? `Notes: ${notes}\n` : ''}\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>The status of your maintenance request has been updated.</p>
      <div class="card">
        <div class="card-row"><span class="label">Issue Title:</span><span class="value">${title}</span></div>
        <div class="card-row"><span class="label">Room:</span><span class="value">${roomNumber || 'N/A'}</span></div>
        <div class="card-row"><span class="label">New Status:</span><span class="value" style="color: #4f46e5; font-weight: 700;">${status}</span></div>
        ${notes ? `<div class="card-row"><span class="label">Staff Notes:</span><span class="value">${notes}</span></div>` : ''}
      </div>
      <p>You can check the updated status in your portal.</p>
    `, 'Maintenance Status Update');
    return { subject: `HostelPro - Maintenance Update: "${title}" is now ${status}`, text, html };
  },

  // 7. Room Allocated or Changed
  roomChanged: (data) => {
    const { name, action = 'Allocated', previousRoom, newRoom, block, floor, reason } = data;
    const text = `Hello ${name || 'Resident'},\n\nYour room allocation has been updated:\nAction: ${action}\nPrevious Room: ${previousRoom || 'None'}\nNew Room: ${newRoom || 'Checked-Out'}\nBlock/Floor: ${block || 'N/A'}, Floor ${floor || 'N/A'}\nReason: ${reason || 'Administrative assignment'}\n\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'Resident'}</strong>,</p>
      <p>Your room allocation status has been updated in the system.</p>
      <div class="card">
        <div class="card-row"><span class="label">Action:</span><span class="value">${action}</span></div>
        ${previousRoom ? `<div class="card-row"><span class="label">Previous Room:</span><span class="value">${previousRoom}</span></div>` : ''}
        <div class="card-row"><span class="label">Assigned Room:</span><span class="value" style="color: #4f46e5; font-weight: 700;">${newRoom || 'Checked-Out'}</span></div>
        ${block ? `<div class="card-row"><span class="label">Block / Floor:</span><span class="value">Block ${block}, Floor ${floor || 1}</span></div>` : ''}
        ${reason ? `<div class="card-row"><span class="label">Reason:</span><span class="value">${reason}</span></div>` : ''}
      </div>
      <p>Please contact the hostel warden if you have any questions regarding your room.</p>
    `, 'Room Assignment Notification');
    return { subject: `HostelPro - Room ${action}: Room ${newRoom || 'Update'}`, text, html };
  },

  // 8. Important Account Notification
  accountNotification: (data) => {
    const { name, title, message } = data;
    const text = `Hello ${name || 'User'},\n\n${title}\n\n${message}\n\nHostelPro Management`;
    const html = buildHtmlLayout(`
      <p>Hello <strong>${name || 'User'}</strong>,</p>
      <h3 style="margin-top: 0; color: #1e293b;">${title}</h3>
      <p>${message}</p>
    `, 'Account Notification');
    return { subject: `HostelPro - ${title}`, text, html };
  }
};

/**
 * Send an email notification using Nodemailer
 * @param {Object} options
 * @param {string} options.to - Recipient email address
 * @param {string} [options.subject] - Email subject
 * @param {string} [options.text] - Plain text body
 * @param {string} [options.html] - HTML body
 * @param {string} [options.template] - Template name from templates map
 * @param {Object} [options.templateData] - Data for template
 * @param {Object} [options.customTransporter] - For testing with custom transporter
 * @returns {Promise<{ success: boolean, status: string, messageId?: string, error?: string }>}
 */
async function sendEmail(options = {}) {
  const { to, template, templateData = {}, customTransporter } = options;

  if (!to || !isValidEmail(to)) {
    return {
      success: false,
      status: 'failed',
      error: `Invalid or missing recipient email address: "${to}"`
    };
  }

  let subject = options.subject;
  let text = options.text;
  let html = options.html;

  if (template && templates[template]) {
    const safeTemplateData = Object.fromEntries(Object.entries(templateData).map(([key, value]) => [
      key,
      typeof value === 'string' ? escapeHtml(value) : value
    ]));
    const rendered = templates[template](safeTemplateData);
    subject = subject || rendered.subject;
    text = text || rendered.text;
    html = html || rendered.html;
  }

  if (!subject) {
    subject = 'HostelPro Notification';
  }

  const transporter = customTransporter || getTransporter();

  if (!transporter) {
    return {
      success: false,
      status: 'unconfigured',
      error: 'SMTP provider is not configured. Please set SMTP_HOST, SMTP_USER, and SMTP_PASS.'
    };
  }

  const from = process.env.EMAIL_FROM || '"HostelPro" <notifications@hostelpro.com>';

  try {
    const info = await transporter.sendMail({
      from,
      to: to.trim(),
      subject,
      text: text || '',
      html: html || text || ''
    });

    return {
      success: true,
      status: 'sent',
      messageId: info.messageId || `msg_${Date.now()}`
    };
  } catch (error) {
    console.error('[EmailService] SMTP provider rejected or failed the request.');
    return {
      success: false,
      status: 'failed',
      error: safeProviderError(error.message, to)
    };
  }
}

module.exports = {
  sendEmail,
  isValidEmail,
  templates,
  getTransporter
};

