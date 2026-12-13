const Notification = require('../models/Notification');
const User = require('../models/User');
const Resident = require('../models/Resident');
const emailService = require('./emailService');
const smsService = require('./smsService');

function safeDeliveryError(value, recipients = []) {
  let message = String(value || 'Provider delivery failed.');
  for (const recipient of recipients.filter(Boolean)) {
    const escaped = String(recipient).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    message = message.replace(new RegExp(escaped, 'gi'), '[redacted]');
  }
  return message.slice(0, 500);
}

/**
 * Dispatch multi-channel notification (in-app, email, SMS) with idempotency
 * @param {Object} options
 * @param {string|mongoose.Types.ObjectId} options.userId - Target recipient User ID
 * @param {string} options.title - Short notification title
 * @param {string} options.message - Notification message body
 * @param {string} [options.type='info'] - 'info' | 'warning' | 'success' | 'error'
 * @param {string|mongoose.Types.ObjectId} [options.relatedId] - Related document ID
 * @param {string} [options.relatedModel] - Related model name
 * @param {string} [options.eventId] - Unique idempotency event key
 * @param {Object} [options.email] - Email options: { template, templateData, subject, text, html, isSecurityOrPayment }
 * @param {Object} [options.sms] - SMS options: { template, templateData, message, isSecurityOrPayment }
 * @returns {Promise<Object>} The created/existing Notification document
 */
async function sendNotification(options) {
  const {
    userId,
    title,
    message,
    type = 'info',
    relatedId = null,
    relatedModel = null,
    eventId = null,
    email = null,
    sms = null
  } = options;

  if (!userId) {
    console.warn('[NotificationService] Missing userId for notification dispatch');
    return null;
  }

  // 1. Idempotency Check: if eventId is provided, check if already sent to this user
  if (eventId) {
    const existingNotification = await Notification.findOne({ user: userId, eventId });
    if (existingNotification) {
      // Duplicate event detected: skip re-delivery
      return existingNotification;
    }
  }

  // 2. Fetch User to inspect preferences and contact details
  let user = null;
  try {
    user = await User.findById(userId);
  } catch (err) {
    console.error('[NotificationService] Error finding user:', err.message);
  }

  if (!user) {
    console.warn(`[NotificationService] User not found for ID: ${userId}`);
    return null;
  }

  // Find resident document if user is a resident (to locate phone number if not on User)
  let resident = null;
  if (user.role === 'resident') {
    try {
      resident = await Resident.findOne({ userId: user._id });
    } catch (e) {}
  }

  const recipientEmail = user.email;
  const recipientPhone = user.phone || (resident ? resident.phone : null);

  const emailPrefsEnabled = user.preferences?.emailNotifications !== false;
  const smsPrefsEnabled = user.preferences?.smsNotifications !== false;

  // 3. Create the in-app notification document first
  const notification = new Notification({
    user: user._id,
    title,
    message,
    type,
    relatedId,
    relatedModel,
    eventId,
    channels: {
      inApp: { status: 'delivered' },
      email: { status: email ? 'pending' : 'skipped' },
      sms: { status: sms ? 'pending' : 'skipped' }
    }
  });

  // Persist the event before external delivery. The unique idempotency index prevents
  // concurrent scheduler instances from dispatching the same event more than once.
  try {
    await notification.save();
  } catch (saveErr) {
    if (saveErr.code === 11000 && eventId) {
      return Notification.findOne({ user: user._id, eventId });
    }
    console.error('[NotificationService] Could not persist notification event:', saveErr.message);
    return null;
  }

  const deliveryTasks = [];

  // 4. Attempt configured Email Delivery without delaying the originating workflow.
  if (email) {
    const isSecurityOrPayment = Boolean(email.isSecurityOrPayment);
    // Respect user preferences unless critical security or payment record
    if (!emailPrefsEnabled && !isSecurityOrPayment) {
      notification.channels.email.status = 'disabled';
    } else if (!recipientEmail) {
      notification.channels.email.status = 'skipped';
      notification.channels.email.error = 'No email address on record';
    } else {
      deliveryTasks.push((async () => {
        try {
          const emailResult = await emailService.sendEmail({
          to: recipientEmail,
          template: email.template,
          templateData: { name: user.name, ...email.templateData },
          subject: email.subject,
          text: email.text,
          html: email.html,
          customTransporter: email.customTransporter
          });

          notification.channels.email.status = emailResult.status;
          notification.channels.email.messageId = emailResult.messageId || null;
          notification.channels.email.error = emailResult.error ? safeDeliveryError(emailResult.error, [recipientEmail]) : null;
          if (emailResult.success) notification.channels.email.sentAt = new Date();
        } catch (emailErr) {
          notification.channels.email.status = 'failed';
          notification.channels.email.error = safeDeliveryError(emailErr.message, [recipientEmail]);
        }
      })());
    }
  }

  // 5. Attempt configured SMS delivery in the same background task set.
  if (sms) {
    const isSecurityOrPayment = Boolean(sms.isSecurityOrPayment);
    // Respect user preferences unless critical security or payment record
    if (!smsPrefsEnabled && !isSecurityOrPayment) {
      notification.channels.sms.status = 'disabled';
    } else if (!recipientPhone) {
      notification.channels.sms.status = 'skipped';
      notification.channels.sms.error = 'No phone number on record';
    } else {
      deliveryTasks.push((async () => {
        try {
          const smsResult = await smsService.sendSMS({
          to: recipientPhone,
          template: sms.template,
          templateData: sms.templateData,
          message: sms.message,
          customClient: sms.customClient
          });

          notification.channels.sms.status = smsResult.status;
          notification.channels.sms.messageId = smsResult.messageId || null;
          notification.channels.sms.error = smsResult.error ? safeDeliveryError(smsResult.error, [recipientPhone, smsService.normalizePhoneNumber(recipientPhone)]) : null;
          if (smsResult.success) notification.channels.sms.sentAt = new Date();
        } catch (smsErr) {
          notification.channels.sms.status = 'failed';
          notification.channels.sms.error = safeDeliveryError(smsErr.message, [recipientPhone, smsService.normalizePhoneNumber(recipientPhone)]);
        }
      })());
    }
  }

  // 6. Persist non-delivery states immediately. External provider calls never block
  // the bill/payment/room workflow; their result updates the durable notification later.
  if (deliveryTasks.length) {
    Promise.allSettled(deliveryTasks).then(async () => {
      try { await notification.save(); }
      catch (saveErr) { console.error('[NotificationService] Could not persist delivery result:', saveErr.message); }
    });
  } else {
    try { await notification.save(); }
    catch (saveErr) { console.error('[NotificationService] Could not persist notification state:', saveErr.message); }
  }

  return notification;
}

// =============================================================================
// HIGH-LEVEL CONVENIENCE EVENT DISPATCHERS
// =============================================================================

/**
 * 1. Notify Resident on New Bill Generation
 */
async function notifyBillCreated({ bill, resident, user }) {
  if (!resident || !user) return;

  const title = 'New Bill Generated';
  const amountFormatted = `INR ${Number(bill.totalAmount || 0).toFixed(2)}`;
  const dueFormatted = bill.dueDate ? new Date(bill.dueDate).toLocaleDateString() : '';
  const message = `A new bill of ${amountFormatted} has been generated with due date ${dueFormatted}.`;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'info',
    relatedId: bill._id,
    relatedModel: 'Bill',
    eventId: `bill_created_${bill._id}`,
    email: {
      template: 'billCreated',
      templateData: {
        name: user.name,
        amount: bill.totalAmount,
        dueDate: bill.dueDate,
        billId: bill._id.toString().slice(-6),
        roomFee: bill.roomFee,
        utilityFee: bill.utilityFee,
        lateFee: bill.lateFee
      }
    }
  });
}

async function notifyBillDueReminder({ bill, resident, user, amountDue }) {
  if (!bill || !user || !resident) return null;
  const dueDateKey = new Date(bill.dueDate).toISOString().slice(0, 10);
  const amount = Math.max(0, Number(amountDue || 0));
  return sendNotification({
    userId: user._id,
    title: 'Upcoming Bill Due',
    message: `Bill #${String(bill._id).slice(-6)} has an outstanding balance of ₹${amount.toFixed(2)} and is due ${new Date(bill.dueDate).toLocaleDateString()}.`,
    type: 'warning',
    relatedId: bill._id,
    relatedModel: 'Bill',
    eventId: `bill_due_reminder_${bill._id}_${dueDateKey}`,
    email: { template: 'billDueReminder', templateData: { name: user.name, amount, dueDate: bill.dueDate, billId: String(bill._id).slice(-6) } },
    sms: { template: 'billDueReminder', templateData: { amount, dueDate: bill.dueDate, billId: String(bill._id).slice(-6) } }
  });
}

/**
 * 2. Notify Resident when a Payment Record is Created
 */
async function notifyPaymentRecorded({ bill, payment, user }) {
  if (!user || !payment) return;

  const title = 'Payment Record Created';
  const amountFormatted = `INR ${Number(payment.amount || 0).toFixed(2)}`;
  const message = `A payment record for ${amountFormatted} has been created for Bill #${(bill?._id || '').toString().slice(-6)}.`;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'success',
    relatedId: payment._id,
    relatedModel: 'Payment',
    eventId: `payment_recorded_${payment.transactionReference || payment._id}`,
    email: {
      template: 'paymentRecorded',
      templateData: {
        name: user.name,
        amount: payment.amount,
        billId: bill ? bill._id.toString().slice(-6) : 'N/A',
        paymentId: payment.transactionReference || payment._id,
        paymentMethod: payment.paymentMethod || 'Academic simulation',
        paidAt: payment.paidAt || new Date()
      },
      isSecurityOrPayment: true // Critical payment receipt policy
    },
    sms: {
      template: 'paymentConfirmation',
      templateData: {
        amount: payment.amount,
        billId: bill ? bill._id.toString().slice(-6) : 'N/A',
        paymentId: payment.transactionReference || payment._id
      },
      isSecurityOrPayment: true // Critical payment receipt policy
    }
  });
}

/**
 * 3. Notify Resident on Payment Plan Setup
 */
async function notifyPaymentPlanCreated({ plan, bill, user }) {
  if (!user || !plan) return;

  const title = 'Payment Plan Created';
  const totalFormatted = `INR ${Number(plan.totalAmount || 0).toFixed(2)}`;
  const message = `An installment payment plan of ${totalFormatted} across ${plan.numberOfInstallments} installments has been created.`;

  const firstInstallment = plan.installments && plan.installments[0];

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'info',
    relatedId: plan.bill,
    relatedModel: 'Bill',
    eventId: `plan_created_${plan._id}`,
    email: {
      template: 'paymentPlanCreated',
      templateData: {
        name: user.name,
        totalAmount: plan.totalAmount,
        installmentsCount: plan.numberOfInstallments,
        installmentAmount: plan.installmentAmount,
        firstDueDate: firstInstallment?.dueDate
      }
    }
  });
}

/**
 * 4. Notify Resident on Installment Due Reminder
 */
async function notifyInstallmentReminder({ plan, installment, user }) {
  if (!user || !installment) return;

  const title = `Reminder: Installment #${installment.installmentNumber} Due`;
  const amountFormatted = `INR ${Number(installment.amount || 0).toFixed(2)}`;
  const dueFormatted = installment.dueDate ? new Date(installment.dueDate).toLocaleDateString() : '';
  const message = `Installment #${installment.installmentNumber} of ${amountFormatted} is due on ${dueFormatted}.`;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'warning',
    relatedId: plan.bill,
    relatedModel: 'Bill',
    eventId: `inst_reminder_${plan._id}_${installment.installmentNumber}`,
    email: {
      template: 'installmentReminder',
      templateData: {
        name: user.name,
        installmentNumber: installment.installmentNumber,
        amount: installment.amount,
        dueDate: installment.dueDate,
        planId: plan._id
      }
    },
    sms: {
      template: 'billDueReminder',
      templateData: {
        amount: installment.amount,
        dueDate: installment.dueDate,
        billId: `Inst #${installment.installmentNumber}`
      }
    }
  });
}

/**
 * 5. Notify Staff and Admins on Maintenance Submission
 */
async function notifyMaintenanceSubmitted({ maintenance, resident, staffUsers = [] }) {
  const notifications = [];

  for (const staff of staffUsers) {
    const p = sendNotification({
      userId: staff._id,
      title: 'New Maintenance Request',
      message: `A new request "${maintenance.title}" was submitted for room.`,
      type: 'info',
      relatedId: maintenance._id,
      relatedModel: 'Maintenance',
      eventId: `maint_submit_${maintenance._id}_staff_${staff._id}`,
      email: {
        template: 'maintenanceSubmitted',
        templateData: {
          name: staff.name,
          title: maintenance.title,
          description: maintenance.description,
          category: maintenance.category
        }
      }
    });
    notifications.push(p);
  }

  return Promise.all(notifications);
}

/**
 * 6. Notify Resident on Maintenance Status Update
 */
async function notifyMaintenanceStatusUpdated({ maintenance, user, newStatus, notes }) {
  if (!user) return;

  const title = 'Maintenance Status Updated';
  const message = `Your request "${maintenance.title}" is now ${newStatus}.`;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'info',
    relatedId: maintenance._id,
    relatedModel: 'Maintenance',
    eventId: `maint_status_${maintenance._id}_${newStatus}`,
    email: {
      template: 'maintenanceStatusUpdated',
      templateData: {
        name: user.name,
        title: maintenance.title,
        status: newStatus,
        notes
      }
    },
    sms: {
      template: 'maintenanceUpdate',
      templateData: {
        title: maintenance.title,
        status: newStatus
      }
    }
  });
}

/**
 * 7. Notify Resident on Room Allocation or Transfer
 */
async function notifyRoomChange({ user, action, previousRoom, newRoom, block, floor, reason, historyId }) {
  if (!user) return;

  const title = `Room ${action} Notification`;
  const message = action === 'Checked-Out'
    ? `You have been checked out from room ${previousRoom || 'your room'}.`
    : `You have been assigned to Room ${newRoom || 'N/A'}${block ? ` (Block ${block})` : ''}.`;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'info',
    relatedId: historyId,
    relatedModel: 'Room',
    eventId: `room_change_${historyId || `${user._id}_${Date.now()}`}`,
    email: {
      template: 'roomChanged',
      templateData: {
        name: user.name,
        action,
        previousRoom,
        newRoom,
        block,
        floor,
        reason
      }
    },
    sms: {
      template: 'roomChange',
      templateData: {
        action,
        newRoom,
        block
      }
    }
  });
}

/**
 * 8. Notify User on Important Account Events (password reset, account created)
 */
async function notifyAccountEvent({ user, title, message }) {
  if (!user) return;

  return sendNotification({
    userId: user._id,
    title,
    message,
    type: 'info',
    relatedId: user._id,
    relatedModel: 'User',
    eventId: `account_event_${user._id}_${Date.now()}`,
    email: {
      template: 'accountNotification',
      templateData: {
        name: user.name,
        title,
        message
      },
      isSecurityOrPayment: true // Account security alert policy
    }
  });
}

module.exports = {
  sendNotification,
  notifyBillCreated,
  notifyBillDueReminder,
  notifyPaymentRecorded,
  notifyPaymentPlanCreated,
  notifyInstallmentReminder,
  notifyMaintenanceSubmitted,
  notifyMaintenanceStatusUpdated,
  notifyRoomChange,
  notifyAccountEvent
};

