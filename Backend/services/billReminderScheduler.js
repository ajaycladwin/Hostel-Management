const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const notificationService = require('./notificationService');

let timer = null;
let running = false;
const COUNTED_PAYMENT_STATUSES = ['Recorded', 'Success'];

async function runDueBillReminders(now = new Date()) {
  if (running) return { skipped: true, sent: 0 };
  running = true;
  let sent = 0;
  try {
    const days = Math.max(0, Math.min(60, Number.parseInt(process.env.BILL_REMINDER_DAYS_BEFORE, 10) || 3));
    const horizon = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const bills = await Bill.find({
      dueDate: { $gte: now, $lte: horizon },
      paymentStatus: { $in: ['Unpaid', 'Partially Paid', 'Overdue'] }
    }).populate({ path: 'resident', populate: { path: 'userId', select: 'name email phone role preferences' } });

    for (const bill of bills) {
      const resident = bill.resident;
      const user = resident?.userId;
      if (!resident || !user) continue;
      const payments = await Payment.find({ bill: bill._id, status: { $in: COUNTED_PAYMENT_STATUSES } }).select('amount').lean();
      const paid = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const outstanding = Math.max(0, Number(bill.totalAmount || 0) - paid);
      if (outstanding <= 0) continue;
      const result = await notificationService.notifyBillDueReminder({ bill, resident, user, amountDue: outstanding });
      if (result) sent += 1;
    }
    return { skipped: false, sent };
  } catch (error) {
    console.error('[BillReminderScheduler] Reminder run failed:', error.message);
    return { skipped: false, sent, error: 'Reminder run failed.' };
  } finally {
    running = false;
  }
}

function startBillReminderScheduler() {
  if (timer) return timer;
  const minutes = Math.max(5, Math.min(1440, Number.parseInt(process.env.NOTIFICATION_REMINDER_INTERVAL_MINUTES, 10) || 60));
  const runSafely = () => { runDueBillReminders().catch(error => console.error('[BillReminderScheduler] Unexpected failure:', error.message)); };
  runSafely();
  timer = setInterval(runSafely, minutes * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function stopBillReminderScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { runDueBillReminders, startBillReminderScheduler, stopBillReminderScheduler };
