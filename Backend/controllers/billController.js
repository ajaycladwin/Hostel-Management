const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const PaymentPlan = require('../models/PaymentPlan');
const Resident = require('../models/Resident');
const User = require('../models/User');
const crypto = require('crypto');
const { createNotification } = require('./notificationController');
const notificationService = require('../services/notificationService');

// Generate bill (Admin and Staff only)
exports.createBill = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Only administrators and staff can create bills' });
    }

    const { resident, room, roomFee, dueDate } = req.body;
    if (!resident || !room || roomFee === undefined || !dueDate) {
      return res.status(400).json({ message: 'Resident, room, room fee, and due date are required' });
    }

    const bill = new Bill(req.body);
    const savedBill = await bill.save();
    
    // Attempt to notify resident if exists
    try {
      if (savedBill.resident) {
        const residentDoc = await Resident.findById(savedBill.resident).populate('userId');
        if (residentDoc && residentDoc.userId) {
          await notificationService.notifyBillCreated({
            bill: savedBill,
            resident: residentDoc,
            user: residentDoc.userId
          });
        }
      }
    } catch (err) {
      console.error('Notification error on bill creation:', err);
    }

    res.status(201).json(savedBill);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get all bills
// Admin and Staff: view all bills
// Resident: view only their own bills
exports.getAllBills = async (req, res) => {
  try {
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      if (!resident) {
        return res.status(200).json([]);
      }
      const bills = await Bill.find({ resident: resident._id })
        .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
        .populate('room');
      return res.status(200).json(bills);
    }

    const bills = await Bill.find()
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email phone' } })
      .populate('room');
    res.status(200).json(bills);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get one bill
// Admin and Staff: view any bill
// Resident: view only if the bill belongs to them
exports.getBillById = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email phone' } })
      .populate('room');
    if (!bill) return res.status(404).json({ message: 'Bill not found' });

    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      const billResidentId = bill.resident?._id ? bill.resident._id.toString() : bill.resident?.toString();
      if (!resident || billResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only view your own bills' });
      }
    }

    res.status(200).json(bill);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get bills of one resident
// Admin and Staff: view any resident's bills
// Resident: can only view their own bills
exports.getBillsByResident = async (req, res) => {
  try {
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      if (!resident || resident._id.toString() !== req.params.residentId) {
        return res.status(403).json({ message: 'Access denied: You can only view your own bills' });
      }
    }

    const bills = await Bill.find({ resident: req.params.residentId })
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('room');
    res.status(200).json(bills);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update bill (Admin and Staff only; residents forbidden)
exports.updateBill = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Only administrators and staff can update bills' });
    }

    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Bill not found' });

    // Payment status must not be arbitrarily updated; only admin can modify payment status directly
    const { paymentStatus, paymentProcessingLock, paidAt, ...updates } = req.body;
    
    if (req.user.role === 'admin' && paymentStatus) {
      bill.paymentStatus = paymentStatus;
    }

    Object.keys(updates).forEach(key => {
      bill[key] = updates[key];
    });

    const updatedBill = await bill.save();
    res.status(200).json(updatedBill);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Record an authorized administrative offline payment; residents cannot use this endpoint.
exports.payBill = async (req, res) => {
  let lockedBillId = null;
  let payment = null;
  try {
    if (!req.user || !['admin', 'staff'].includes(req.user.role)) {
      return res.status(403).json({ message: 'Access denied: Residents cannot manually mark bills as paid' });
    }
    const bill = await Bill.findOneAndUpdate(
      { _id: req.params.id, paymentStatus: { $ne: 'Paid' }, paymentProcessingLock: { $ne: true } },
      { $set: { paymentProcessingLock: true } },
      { new: true }
    );
    if (!bill) {
      const existing = await Bill.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Bill not found' });
      return res.status(409).json({ message: existing.paymentStatus === 'Paid' ? 'Bill is already paid' : 'A payment is already being processed.' });
    }
    lockedBillId = bill._id;

    const existingPayments = await Payment.find({ bill: bill._id, status: { $in: ['Recorded', 'Success'] } });
    const alreadyPaidPaise = existingPayments.reduce((sum, row) => sum + Math.round(Number(row.amount || 0) * 100), 0);
    const remainingPaise = Math.max(0, Math.round(Number(bill.totalAmount || 0) * 100) - alreadyPaidPaise);
    if (remainingPaise <= 0) {
      const updatedBill = await Bill.findOneAndUpdate(
        { _id: bill._id, paymentProcessingLock: true },
        { $set: { paymentStatus: 'Paid', paidAt: new Date(), paymentProcessingLock: false } },
        { new: true }
      );
      lockedBillId = null;
      return res.status(200).json(updatedBill);
    }

    payment = await Payment.create({
      bill: bill._id,
      resident: bill.resident,
      amount: remainingPaise / 100,
      paymentMethod: ['Cash', 'Bank Transfer'].includes(req.body?.paymentMethod) ? req.body.paymentMethod : 'Cash',
      transactionReference: `OFF-${crypto.randomUUID().toUpperCase()}`,
      status: 'Recorded',
      paidAt: new Date()
    });

    const updatedBill = await Bill.findOneAndUpdate(
      { _id: bill._id, paymentProcessingLock: true },
      { $set: { paymentStatus: 'Paid', paidAt: payment.paidAt, paymentProcessingLock: false } },
      { new: true }
    );
    if (!updatedBill) throw new Error('Could not update bill after recording administrative payment.');
    lockedBillId = null;

    await PaymentPlan.updateMany(
      { bill: bill._id, status: 'Active' },
      { $set: { status: 'Completed', remainingBalance: 0, amountPaid: bill.totalAmount } }
    );
    try {
      const residentDoc = await Resident.findById(bill.resident).populate('userId');
      if (residentDoc?.userId) await notificationService.notifyPaymentRecorded({ bill: updatedBill, payment, user: residentDoc.userId });
    } catch (notificationError) {
      console.error('Administrative payment notification failed:', notificationError);
    }
    return res.status(200).json(updatedBill);
  } catch (error) {
    console.error('Administrative payment record failed:', error);
    if (payment) await Payment.findByIdAndDelete(payment._id).catch(cleanupError => console.error('Payment cleanup failed:', cleanupError));
    if (lockedBillId) await Bill.updateOne({ _id: lockedBillId, paymentProcessingLock: true }, { $set: { paymentProcessingLock: false } }).catch(cleanupError => console.error('Bill payment lock cleanup failed:', cleanupError));
    return res.status(500).json({ message: 'Unable to record the administrative payment.' });
  }
};

// Delete bill (Admin and Staff only; residents forbidden)
exports.deleteBill = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Only administrators and staff can delete bills' });
    }

    const bill = await Bill.findByIdAndDelete(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Bill not found' });
    res.status(200).json({ message: 'Bill deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Resident simulated payment processing is handled by internalPaymentController.

// Get payment transaction history
// Admin & Staff: view all payment transactions
// Resident: view only their own payment transactions
exports.getPaymentHistory = async (req, res) => {
  try {
    let query = {};
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      if (!resident) {
        return res.status(200).json([]);
      }
      query = { resident: resident._id };
    }

    const payments = await Payment.find(query)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('bill', 'totalAmount dueDate paymentStatus')
      .sort({ paidAt: -1, createdAt: -1 });

    res.status(200).json(payments);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
