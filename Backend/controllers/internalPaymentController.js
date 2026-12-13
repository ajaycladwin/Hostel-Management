const crypto = require('crypto');
const mongoose = require('mongoose');
const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const PaymentPlan = require('../models/PaymentPlan');
const Resident = require('../models/Resident');
const notificationService = require('../services/notificationService');

const METHODS = new Set(['UPI', 'Card', 'Net Banking']);
const COUNTED_PAYMENT_STATUSES = ['Recorded', 'Success']; // Success keeps legacy history readable.
const toPaise = amount => Math.round(Number(amount || 0) * 100);
const newReference = () => `SIM-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
const validRequestKey = value => typeof value === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(value);

async function residentOwnsBill(user, bill) {
  const resident = await Resident.findOne({ userId: user._id });
  const billResidentId = bill.resident?._id || bill.resident;
  return resident && resident._id.toString() === billResidentId.toString() ? resident : null;
}

async function returnExistingPayment(req, res, billId, residentId, idempotencyKey) {
  const existing = await Payment.findOne({ idempotencyKey });
  if (!existing) return false;
  if (existing.bill.toString() !== billId.toString() || existing.resident.toString() !== residentId.toString()) {
    res.status(409).json({ message: 'This request key was already used for a different payment.' });
    return true;
  }
  const bill = await Bill.findById(existing.bill);
  res.status(200).json({ message: 'This payment was already recorded.', payment: existing, bill, replayed: true });
  return true;
}

exports.payBill = async (req, res) => {
  let lockedBillId = null;
  let savedPaymentId = null;
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid bill ID.' });
    const { amount, paymentMethod, idempotencyKey } = req.body || {};
    if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7 || toPaise(amount) <= 0) {
      return res.status(400).json({ message: 'Payment amount must be greater than zero.' });
    }
    if (!METHODS.has(paymentMethod)) return res.status(400).json({ message: 'Choose UPI, Card, or Net Banking.' });
    if (!validRequestKey(idempotencyKey)) return res.status(400).json({ message: 'A valid payment request key is required.' });

    const bill = await Bill.findById(req.params.id).populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } });
    if (!bill) return res.status(404).json({ message: 'Bill not found.' });
    const resident = await residentOwnsBill(req.user, bill);
    if (!resident) return res.status(403).json({ message: 'You can only pay your own bill.' });

    if (await returnExistingPayment(req, res, bill._id, resident._id, idempotencyKey)) return;
    if (await PaymentPlan.exists({ bill: bill._id, status: 'Active' })) {
      return res.status(409).json({ message: 'This bill has an active installment plan. Record the eligible installment from Payment Plans.' });
    }

    const locked = await Bill.findOneAndUpdate(
      { _id: bill._id, paymentProcessingLock: { $ne: true }, paymentStatus: { $ne: 'Paid' } },
      { $set: { paymentProcessingLock: true } },
      { new: true }
    );
    if (!locked) return res.status(409).json({ message: 'A payment for this bill is already being processed. Refresh and try again.' });
    lockedBillId = bill._id;

    const previousPayments = await Payment.find({ bill: bill._id, status: { $in: COUNTED_PAYMENT_STATUSES } });
    const paidPaise = previousPayments.reduce((sum, payment) => sum + toPaise(payment.amount), 0);
    const outstandingPaise = Math.max(0, toPaise(locked.totalAmount) - paidPaise);
    const requestedPaise = toPaise(amount);
    if (outstandingPaise <= 0) {
      await Bill.updateOne({ _id: bill._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false, paymentStatus: 'Paid' } });
      lockedBillId = null;
      return res.status(400).json({ message: 'This bill has no outstanding balance.' });
    }
    if (requestedPaise > outstandingPaise) {
      await Bill.updateOne({ _id: bill._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } });
      lockedBillId = null;
      return res.status(400).json({ message: 'Payment amount cannot exceed the outstanding balance.' });
    }

    const duplicate = await Payment.findOne({ idempotencyKey });
    if (duplicate) {
      await Bill.updateOne({ _id: bill._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } });
      lockedBillId = null;
      if (duplicate.bill.toString() === bill._id.toString() && duplicate.resident.toString() === resident._id.toString()) {
        return res.status(200).json({ message: 'This payment was already recorded.', payment: duplicate, bill, replayed: true });
      }
      return res.status(409).json({ message: 'This request key was already used for a different payment.' });
    }

    const payment = await Payment.create({
      bill: bill._id,
      resident: resident._id,
      amount: requestedPaise / 100,
      paymentMethod,
      transactionReference: newReference(),
      idempotencyKey,
      status: 'Recorded',
      paidAt: new Date()
    });
    savedPaymentId = payment._id;

    const remainingPaise = outstandingPaise - requestedPaise;
    const updatedBill = await Bill.findOneAndUpdate(
      { _id: bill._id, paymentProcessingLock: true },
      { $set: {
        paymentStatus: remainingPaise === 0 ? 'Paid' : 'Partially Paid',
        paidAt: remainingPaise === 0 ? new Date() : bill.paidAt,
        paymentProcessingLock: false
      } },
      { new: true }
    );
    if (!updatedBill) throw new Error('Could not atomically update the bill after recording payment.');
    lockedBillId = null;
    savedPaymentId = null;
    bill.paymentStatus = updatedBill.paymentStatus;
    bill.paidAt = updatedBill.paidAt;

    try {
      const user = await Resident.findById(resident._id).populate('userId');
      if (user?.userId) await notificationService.notifyPaymentRecorded({ bill, payment, user: user.userId });
    } catch (notificationError) {
      console.error('Academic payment notification failed:', notificationError);
    }

    return res.status(201).json({ message: 'Payment recorded in the academic simulation.', payment, bill: updatedBill });
  } catch (error) {
    console.error('Internal bill payment failed:', error);
    if (savedPaymentId) await Payment.findByIdAndDelete(savedPaymentId).catch(cleanupError => console.error('Payment cleanup failed:', cleanupError));
    if (lockedBillId) await Bill.updateOne({ _id: lockedBillId, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } }).catch(cleanupError => console.error('Payment lock cleanup failed:', cleanupError));
    if (error?.code === 11000) return res.status(409).json({ message: 'This payment request has already been recorded.' });
    return res.status(500).json({ message: 'Unable to record this payment. The bill was not marked paid.' });
  }
};

exports.payInstallment = async (req, res) => {
  let lockedPlanId = null;
  let savedPaymentId = null;
  try {
    const { id, installmentNumber } = req.params;
    const installmentNo = Number(installmentNumber);
    const { paymentMethod, idempotencyKey } = req.body || {};
    if (!mongoose.isValidObjectId(id) || !Number.isInteger(installmentNo) || installmentNo < 1) {
      return res.status(400).json({ message: 'Invalid payment plan or installment.' });
    }
    if (!METHODS.has(paymentMethod)) return res.status(400).json({ message: 'Choose UPI, Card, or Net Banking.' });
    if (!validRequestKey(idempotencyKey)) return res.status(400).json({ message: 'A valid payment request key is required.' });

    let plan = await PaymentPlan.findById(id);
    if (!plan) return res.status(404).json({ message: 'Payment plan not found.' });
    if (req.user?.role !== 'resident') return res.status(403).json({ message: 'Only residents can record installment payments.' });
    const resident = await Resident.findOne({ userId: req.user._id });
    if (!resident || resident._id.toString() !== plan.resident.toString()) {
      return res.status(403).json({ message: 'You can only pay installments on your own plan.' });
    }
    if (await returnExistingPayment(req, res, plan.bill, resident._id, idempotencyKey)) return;

    const locked = await PaymentPlan.findOneAndUpdate(
      { _id: plan._id, status: 'Active', paymentProcessingLock: { $ne: true } },
      { $set: { paymentProcessingLock: true } },
      { new: true }
    );
    if (!locked) return res.status(409).json({ message: 'The installment plan is not active or a payment is already processing.' });
    lockedPlanId = locked._id;
    plan = locked;
    const installment = plan.installments.find(row => row.installmentNumber === installmentNo);
    if (!installment) {
      await PaymentPlan.updateOne({ _id: plan._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } });
      lockedPlanId = null;
      return res.status(404).json({ message: 'Installment not found.' });
    }
    if (!['Pending', 'Overdue'].includes(installment.status) || installment.amount <= 0) {
      await PaymentPlan.updateOne({ _id: plan._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } });
      lockedPlanId = null;
      return res.status(400).json({ message: 'This installment is not eligible for payment.' });
    }
    const duplicate = await Payment.findOne({ idempotencyKey });
    if (duplicate) {
      await PaymentPlan.updateOne({ _id: plan._id, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } });
      lockedPlanId = null;
      if (duplicate.bill.toString() === plan.bill.toString() && duplicate.resident.toString() === resident._id.toString()) {
        return res.status(200).json({ message: 'This payment was already recorded.', payment: duplicate, plan, replayed: true });
      }
      return res.status(409).json({ message: 'This request key was already used for a different payment.' });
    }

    const payment = await Payment.create({
      bill: plan.bill,
      resident: resident._id,
      amount: Math.round(installment.amount * 100) / 100,
      paymentMethod,
      transactionReference: newReference(),
      idempotencyKey,
      status: 'Recorded',
      paidAt: new Date()
    });
    savedPaymentId = payment._id;
    installment.status = 'Paid';
    installment.amountPaid = installment.amount;
    installment.paidAt = payment.paidAt;
    installment.payment = payment._id;
    const paidTotal = plan.installments.reduce((sum, row) => sum + Number(row.amountPaid || 0), 0);
    plan.amountPaid = Math.round(paidTotal * 100) / 100;
    plan.remainingBalance = Math.max(0, Math.round((plan.totalAmount - plan.amountPaid) * 100) / 100);
    const allPaid = plan.installments.every(row => row.status === 'Paid');
    if (allPaid || plan.remainingBalance === 0) plan.status = 'Completed';
    plan.paymentProcessingLock = false;
    await plan.save();
    lockedPlanId = null;

    const bill = await Bill.findById(plan.bill);
    const payments = await Payment.find({ bill: bill._id, status: { $in: COUNTED_PAYMENT_STATUSES } });
    const remainingPaise = Math.max(0, toPaise(bill.totalAmount) - payments.reduce((sum, row) => sum + toPaise(row.amount), 0));
    const updatedBill = await Bill.findOneAndUpdate(
      { _id: bill._id },
      { $set: {
        paymentStatus: remainingPaise === 0 ? 'Paid' : 'Partially Paid',
        paidAt: remainingPaise === 0 ? payment.paidAt : bill.paidAt
      } },
      { new: true }
    );
    savedPaymentId = null;
    return res.status(201).json({ message: 'Installment recorded in the academic simulation.', payment, plan, bill: updatedBill });
  } catch (error) {
    console.error('Internal installment payment failed:', error);
    if (savedPaymentId) await Payment.findByIdAndDelete(savedPaymentId).catch(cleanupError => console.error('Payment cleanup failed:', cleanupError));
    if (lockedPlanId) await PaymentPlan.updateOne({ _id: lockedPlanId, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } }).catch(cleanupError => console.error('Plan payment lock cleanup failed:', cleanupError));
    if (error?.code === 11000) return res.status(409).json({ message: 'This payment request has already been recorded.' });
    return res.status(500).json({ message: 'Unable to record this installment. Refresh the plan and payment history.' });
  }
};
