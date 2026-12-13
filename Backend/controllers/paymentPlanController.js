const PaymentPlan = require('../models/PaymentPlan');
const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const Resident = require('../models/Resident');
const { createNotification } = require('./notificationController');
const notificationService = require('../services/notificationService');

// Helper to get resident profile for authenticated user
const getResidentForUser = async (userId) => {
  return await Resident.findOne({ userId });
};

// Helper to mark past-due pending installments as Overdue
const syncOverdueInstallments = (plan) => {
  if (!plan || plan.status !== 'Active' || !Array.isArray(plan.installments)) return false;
  const now = new Date();
  let modified = false;
  plan.installments.forEach((inst) => {
    if (inst.status === 'Pending' && inst.dueDate && new Date(inst.dueDate) < now) {
      inst.status = 'Overdue';
      modified = true;
    }
  });
  return modified;
};

// Create a payment plan (Admin only)
exports.createPaymentPlan = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can create payment plans' });
    }

    const { billId, numberOfInstallments, planName, firstDueDate, dueDates } = req.body;

    if (!billId || !numberOfInstallments) {
      return res.status(400).json({ message: 'Bill ID and number of installments are required' });
    }

    const bill = await Bill.findById(billId).populate('resident');
    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }

    if (bill.paymentStatus === 'Paid') {
      return res.status(400).json({ message: 'Cannot create payment plan for an already paid bill' });
    }

    // Prevent duplicate plans for the same outstanding bill unless cancelled or completed
    const existingPlan = await PaymentPlan.findOne({
      bill: bill._id,
      status: 'Active'
    });

    if (existingPlan) {
      return res.status(400).json({ message: 'An active payment plan already exists for this bill' });
    }

    const n = parseInt(numberOfInstallments, 10);
    if (isNaN(n) || n < 2 || n > 24) {
      return res.status(400).json({ message: 'Number of installments must be between 2 and 24' });
    }

    // Calculate outstanding unpaid balance so sum of installments never exceeds eligible bill amount
    const verifiedPayments = await Payment.find({ bill: bill._id, status: { $in: ['Recorded', 'Success'] } });
    const alreadyPaid = verifiedPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const totalAmount = Math.max(0, Math.round(((bill.totalAmount || 0) - alreadyPaid) * 100) / 100);
    if (!totalAmount || totalAmount <= 0) {
      return res.status(400).json({ message: 'Eligible bill amount must be greater than zero' });
    }

    // Calculate installments handling rounding so the sum precisely equals totalAmount
    const baseAmount = Math.floor((totalAmount / n) * 100) / 100;
    const remainder = Math.round((totalAmount - (baseAmount * (n - 1))) * 100) / 100;

    const startDate = firstDueDate ? new Date(firstDueDate) : new Date(bill.dueDate || Date.now());
    const installments = [];

    for (let i = 1; i <= n; i++) {
      const instAmount = (i === n) ? remainder : baseAmount;
      let dueDate;
      if (Array.isArray(dueDates) && dueDates[i - 1]) {
        dueDate = new Date(dueDates[i - 1]);
      } else {
        dueDate = new Date(startDate);
        dueDate.setDate(dueDate.getDate() + (i - 1) * 30);
      }

      installments.push({
        installmentNumber: i,
        amount: instAmount,
        dueDate,
        amountPaid: 0,
        status: 'Pending'
      });
    }

    // Double check sum equality
    const calculatedTotal = installments.reduce((acc, curr) => acc + curr.amount, 0);
    if (Math.abs(calculatedTotal - totalAmount) > 0.01) {
      return res.status(400).json({ message: 'Error calculating installment sum to match plan total' });
    }

    const residentId = bill.resident._id || bill.resident;

    const paymentPlan = new PaymentPlan({
      resident: residentId,
      bill: bill._id,
      planName: planName || `Installment Plan - Bill #${bill._id.toString().substring(0, 8)}`,
      totalAmount,
      numberOfInstallments: n,
      installmentAmount: baseAmount,
      amountPaid: 0,
      remainingBalance: totalAmount,
      status: 'Active',
      createdBy: req.user._id,
      installments
    });

    const savedPlan = await paymentPlan.save();

    // Populate for response
    const populatedPlan = await PaymentPlan.findById(savedPlan._id)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill')
      .populate('createdBy', 'name email role');

    // Notify resident if available
    try {
      const residentDoc = await Resident.findById(residentId).populate('userId');
      if (residentDoc && residentDoc.userId) {
        await notificationService.notifyPaymentPlanCreated({
          plan: populatedPlan,
          bill,
          user: residentDoc.userId
        });
      }
    } catch (notifErr) {
      console.error('Error sending notification for payment plan:', notifErr);
    }

    res.status(201).json(populatedPlan);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get all payment plans
// Admin and Staff: view all
// Resident: view only their own payment plans
exports.getPaymentPlans = async (req, res) => {
  try {
    let query = {};

    if (req.user && req.user.role === 'resident') {
      const resident = await getResidentForUser(req.user._id);
      if (!resident) {
        return res.status(200).json([]);
      }
      query = { resident: resident._id };
    }

    const plans = await PaymentPlan.find(query)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill')
      .populate('createdBy', 'name email role')
      .populate('installments.payment')
      .sort({ createdAt: -1 });

    for (const plan of plans) {
      if (syncOverdueInstallments(plan)) {
        await plan.save();
      }
    }

    res.status(200).json(plans);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get a payment plan by ID
// Resident: can only view if it belongs to them
exports.getPaymentPlanById = async (req, res) => {
  try {
    const plan = await PaymentPlan.findById(req.params.id)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill')
      .populate('createdBy', 'name email role')
      .populate('installments.payment');

    if (!plan) {
      return res.status(404).json({ message: 'Payment plan not found' });
    }

    if (req.user && req.user.role === 'resident') {
      const resident = await getResidentForUser(req.user._id);
      const planResidentId = plan.resident?._id ? plan.resident._id.toString() : plan.resident?.toString();
      if (!resident || planResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only view your own payment plans' });
      }
    }

    if (syncOverdueInstallments(plan)) {
      await plan.save();
    }

    res.status(200).json(plan);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get payment plan for a specific bill
exports.getPaymentPlanByBill = async (req, res) => {
  try {
    const plan = await PaymentPlan.findOne({ bill: req.params.billId })
      .sort({ status: 1, createdAt: -1 })
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill')
      .populate('createdBy', 'name email role')
      .populate('installments.payment');

    if (!plan) {
      return res.status(404).json({ message: 'No payment plan found for this bill' });
    }

    if (req.user && req.user.role === 'resident') {
      const resident = await getResidentForUser(req.user._id);
      const planResidentId = plan.resident?._id ? plan.resident._id.toString() : plan.resident?.toString();
      if (!resident || planResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only view your own payment plans' });
      }
    }

    if (syncOverdueInstallments(plan)) {
      await plan.save();
    }

    res.status(200).json(plan);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update an active payment plan's name or unpaid installment due dates (Admin only)
exports.updatePaymentPlan = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can update payment plans' });
    }

    const plan = await PaymentPlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ message: 'Payment plan not found' });
    }
    if (plan.status !== 'Active') {
      return res.status(400).json({ message: `Cannot update a plan that is ${plan.status.toLowerCase()}` });
    }

    const { planName, dueDates } = req.body || {};
    if (typeof planName === 'string' && planName.trim()) {
      plan.planName = planName.trim();
    }

    if (Array.isArray(dueDates)) {
      dueDates.forEach((dateStr, idx) => {
        if (dateStr && plan.installments[idx] && plan.installments[idx].status !== 'Paid') {
          const parsed = new Date(dateStr);
          if (!isNaN(parsed.getTime())) {
            plan.installments[idx].dueDate = parsed;
            plan.installments[idx].status = parsed < new Date() ? 'Overdue' : 'Pending';
          }
        }
      });
    }

    await plan.save();
    const updated = await PaymentPlan.findById(plan._id)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill')
      .populate('createdBy', 'name email role')
      .populate('installments.payment');

    res.status(200).json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Cancel an eligible payment plan (Admin only)
exports.cancelPaymentPlan = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can cancel payment plans' });
    }

    const plan = await PaymentPlan.findById(req.params.id);
    if (!plan) {
      return res.status(404).json({ message: 'Payment plan not found' });
    }

    if (plan.status === 'Completed') {
      return res.status(400).json({ message: 'Cannot cancel a completed payment plan' });
    }
    if (plan.status === 'Cancelled') {
      return res.status(400).json({ message: 'Payment plan is already cancelled' });
    }

    plan.status = 'Cancelled';
    await plan.save();

    res.status(200).json({ message: 'Payment plan cancelled successfully', plan });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Installment payments are handled by internalPaymentController.

// Send Installment Reminder (Admin or Staff)
exports.sendInstallmentReminder = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Only staff and administrators can trigger reminders' });
    }

    const { id, installmentNumber } = req.params;
    const plan = await PaymentPlan.findById(id).populate({ path: 'resident', populate: { path: 'userId' } });
    if (!plan) return res.status(404).json({ message: 'Payment plan not found' });

    const installment = plan.installments.find(i => i.installmentNumber === parseInt(installmentNumber, 10));
    if (!installment) return res.status(404).json({ message: 'Installment not found' });

    if (installment.status === 'Paid') {
      return res.status(400).json({ message: 'Cannot send reminder for an already paid installment' });
    }

    const targetUser = plan.resident?.userId;
    if (!targetUser) return res.status(400).json({ message: 'Resident user account not found' });

    const notif = await notificationService.notifyInstallmentReminder({
      plan,
      installment,
      user: targetUser
    });

    res.status(200).json({ message: 'Installment reminder dispatched', notification: notif });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
