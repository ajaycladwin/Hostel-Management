const twilio = require('twilio');

/**
 * Validate phone number format (E.164 or common domestic phone formats)
 */
function isValidPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return false;
  const cleaned = phone.replace(/[\s\-\(\)\.]/g, '');
  // Accepts +[country code][number] or 10-15 digits
  const phoneRegex = /^\+?[1-9]\d{9,14}$/;
  return phoneRegex.test(cleaned);
}

function safeProviderError(value, recipient) {
  let message = String(value || 'SMS provider delivery failed.');
  for (const secret of [process.env.TWILIO_AUTH_TOKEN, process.env.TWILIO_ACCOUNT_SID, recipient, process.env.TWILIO_PHONE_NUMBER].filter(Boolean)) {
    const escaped = String(secret).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    message = message.replace(new RegExp(escaped, 'gi'), '[redacted]');
  }
  return message.slice(0, 500);
}

/**
 * Normalize phone number to E.164 format if possible
 */
function normalizePhoneNumber(phone, defaultCountryCode = '+1') {
  if (!phone) return null;
  let cleaned = phone.replace(/[\s\-\(\)\.]/g, '');
  if (!cleaned.startsWith('+')) {
    const configuredCode = process.env.DEFAULT_COUNTRY_CODE || defaultCountryCode || '+1';
    const code = configuredCode.startsWith('+') ? configuredCode : `+${configuredCode}`;
    cleaned = cleaned.length === 10 ? `${code}${cleaned}` : `+${cleaned}`;
  }
  return cleaned;
}

/**
 * Formats concise SMS content for the 4 required events
 */
const smsTemplates = {
  // 1. Payment confirmation
  paymentConfirmation: (data) => {
    const { amount, billId, paymentId } = data;
    const ref = paymentId ? ` Ref:${String(paymentId).slice(-6)}` : '';
    return `HostelPro: Payment record of INR ${Number(amount).toFixed(2)} for Bill #${billId || 'N/A'}${ref} was created in the academic simulation.`;
  },

  // 2. Bill due reminder
  billDueReminder: (data) => {
    const { amount, dueDate, billId } = data;
    const due = dueDate ? new Date(dueDate).toLocaleDateString() : 'soon';
    return `HostelPro: Reminder - Bill #${billId || ''} of INR ${Number(amount).toFixed(2)} is due on ${due}. Pay via your resident portal.`;
  },

  // 3. Important maintenance updates
  maintenanceUpdate: (data) => {
    const { title, status } = data;
    const cleanTitle = (title || 'Request').slice(0, 30);
    return `HostelPro: Maintenance update - "${cleanTitle}" status is now ${status}. Check portal for details.`;
  },

  // 4. Room allocation/change notifications
  roomChange: (data) => {
    const { action = 'Allocated', newRoom, block } = data;
    const loc = block ? ` (Blk ${block})` : '';
    return `HostelPro: Room ${action} - You are assigned to Room ${newRoom || 'N/A'}${loc}. Details in portal.`;
  }
};

/**
 * Get configured Twilio client
 */
function getTwilioClient() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;

  if (!accountSid || !authToken) {
    return null;
  }

  try {
    return twilio(accountSid, authToken, { timeout: 15000 });
  } catch (err) {
    console.error('[SMSService] Error initializing Twilio client:', err.message);
    return null;
  }
}

function isTestMode() {
  return process.env.SMS_MODE === 'test';
}

/**
 * Send an SMS message
 * @param {Object} options
 * @param {string} options.to - Recipient phone number
 * @param {string} [options.message] - Raw SMS text
 * @param {string} [options.template] - Template name
 * @param {Object} [options.templateData] - Data for template
 * @param {Object} [options.customClient] - Optional injected client for testing
 * @returns {Promise<{ success: boolean, status: string, messageId?: string, error?: string }>}
 */
async function sendSMS(options = {}) {
  const { to, template, templateData = {}, customClient } = options;

  if (!to || !isValidPhoneNumber(to)) {
    return {
      success: false,
      status: 'failed',
      error: `Invalid or missing recipient phone number: "${to}"`
    };
  }

  let message = options.message;
  if (template && smsTemplates[template]) {
    message = smsTemplates[template](templateData);
  }

  if (!message || !message.trim()) {
    return {
      success: false,
      status: 'failed',
      error: 'SMS message body cannot be empty'
    };
  }

  // Test mode is deliberately non-delivering: it records no claim of real SMS delivery.
  if (!customClient && isTestMode()) {
    return {
      success: false,
      status: 'test_mode',
      error: 'SMS test mode is enabled. No SMS was sent.'
    };
  }

  // Keep SMS concise
  const trimmedMessage = message.trim();

  const client = customClient || getTwilioClient();
  const fromPhone = process.env.TWILIO_PHONE_NUMBER;

  if (!client || (!fromPhone && !customClient)) {
    return {
      success: false,
      status: 'unconfigured',
      error: 'Twilio SMS credentials not configured. Please set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER.'
    };
  }

  const normalizedTo = normalizePhoneNumber(to);

  try {
    const response = await client.messages.create({
      body: trimmedMessage,
      from: fromPhone || '+15005550006',
      to: normalizedTo
    });

    return {
      success: true,
      status: 'sent',
      messageId: response.sid || `sms_${Date.now()}`
    };
  } catch (error) {
    console.error('[SMSService] SMS provider rejected or failed the request.');
    return {
      success: false,
      status: 'failed',
      error: safeProviderError(error.message, to)
    };
  }
}

module.exports = {
  sendSMS,
  isValidPhoneNumber,
  normalizePhoneNumber,
  smsTemplates,
  getTwilioClient,
  isTestMode
};

