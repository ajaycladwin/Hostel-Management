const Bill = require('../models/Bill');
const Payment = require('../models/Payment');
const PaymentPlan = require('../models/PaymentPlan');
const Resident = require('../models/Resident');
const User = require('../models/User');
const Razorpay = require('razorpay');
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
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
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
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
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
    const { paymentStatus, razorpayOrderId, razorpayPaymentId, razorpaySignature, ...updates } = req.body;
    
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

// Mark bill as paid (Admin and Staff manual/offline process; residents forbidden)
exports.payBill = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Residents cannot manually mark bills as paid' });
    }

    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Bill not found' });

    if (bill.paymentStatus === 'Paid') {
      return res.status(400).json({ message: 'Bill is already paid' });
    }

    bill.paymentStatus = 'Paid';
    bill.paidAt = new Date();

    const updatedBill = await bill.save();

    // Record administrative offline payment
    let payment = null;
    try {
      const existingPayments = await Payment.find({ bill: bill._id, status: 'Success' });
      const alreadyPaid = existingPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
      const remainingDue = Math.max(0, Math.round(((bill.totalAmount || 0) - alreadyPaid) * 100) / 100);

      payment = await Payment.create({
        bill: bill._id,
        resident: bill.resident,
        amount: remainingDue > 0 ? remainingDue : bill.totalAmount,
        gateway: req.body.gateway || 'Cash',
        status: 'Success',
        paidAt: new Date()
      });

      await PaymentPlan.updateMany(
        { bill: bill._id, status: 'Active' },
        { $set: { status: 'Completed', remainingBalance: 0, amountPaid: bill.totalAmount } }
      );

      const residentDoc = await Resident.findById(bill.resident).populate('userId');
      if (residentDoc && residentDoc.userId) {
        await notificationService.notifyPaymentVerified({
          bill: updatedBill,
          payment,
          user: residentDoc.userId
        });
      }
    } catch (payErr) {
      console.error('Error recording manual payment record or sending notification:', payErr);
    }

    res.status(200).json(updatedBill);
  } catch (error) {
    res.status(400).json({ message: error.message });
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

// Create Razorpay Order
// Resident can initiate payment for their own eligible bills
exports.createRazorpayOrder = async (req, res) => {
  try {
    const bill = await Bill.findById(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Bill not found' });

    // Enforce ownership: Resident can only initiate payment for their own bills
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      const billResidentId = bill.resident?._id ? bill.resident._id.toString() : bill.resident?.toString();
      if (!resident || billResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You cannot initiate payment for another resident\'s bill' });
      }
    }
    
    if (bill.paymentStatus === 'Paid') {
      return res.status(400).json({ message: 'Bill is already paid' });
    }

    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(500).json({ message: 'Razorpay credentials not configured on server' });
    }

    const successfulPayments = await Payment.find({ bill: bill._id, status: 'Success' });
    const paidSoFar = successfulPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const remainingAmount = Math.max(0, Math.round(((bill.totalAmount || 0) - paidSoFar) * 100) / 100);

    const amountInPaise = Math.round(remainingAmount * 100);
    if (amountInPaise <= 0) {
      return res.status(400).json({ message: 'Bill amount must be greater than zero to create an order' });
    }

    const instance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    const options = {
      amount: amountInPaise,
      currency: "INR",
      receipt: `receipt_bill_${bill._id}`,
    };

    const order = await instance.orders.create(options);
    if (!order || !order.id) {
      return res.status(500).json({ message: 'Error creating Razorpay order' });
    }

    // Persist order association on bill before returning to client
    bill.razorpayOrderId = order.id;
    await bill.save();

    res.status(200).json({ order, key_id: process.env.RAZORPAY_KEY_ID });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Verify Razorpay Payment
// Cryptographically verify signatures on the backend; never trust frontend alone
exports.verifyRazorpayPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const billId = req.params.id;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ message: 'Missing required Razorpay payment verification fields' });
    }

    const bill = await Bill.findById(billId).populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } });
    if (!bill) {
      return res.status(404).json({ message: 'Bill not found' });
    }

    // Enforce ownership: Resident can only verify payment for their own bills
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id });
      const billResidentId = bill.resident?._id ? bill.resident._id.toString() : bill.resident?.toString();
      if (!resident || billResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You cannot verify payment for another resident\'s bill' });
      }
    }

    // Prevent duplicate payment processing if bill is already paid
    if (bill.paymentStatus === 'Paid') {
      return res.status(400).json({ message: 'Bill has already been paid' });
    }

    // Verify order association: The order must match the order generated for this bill
    if (!bill.razorpayOrderId || bill.razorpayOrderId !== razorpay_order_id) {
      return res.status(400).json({ message: 'Order ID mismatch: Payment does not match the generated order for this bill' });
    }

    // Prevent duplicate payment processing: ensure payment ID was not already used
    const duplicatePayment = await Payment.findOne({ gatewayPaymentId: razorpay_payment_id, status: 'Success' });
    if (duplicatePayment) {
      return res.status(400).json({ message: 'Duplicate payment: This payment ID has already been processed' });
    }

    const duplicateBill = await Bill.findOne({ razorpayPaymentId: razorpay_payment_id, paymentStatus: 'Paid' });
    if (duplicateBill) {
      return res.status(400).json({ message: 'Duplicate payment: This payment ID is already applied to a bill' });
    }

    // Cryptographic signature verification using backend secret key
    if (!process.env.RAZORPAY_KEY_SECRET) {
      return res.status(500).json({ message: 'Razorpay secret is not configured on the server' });
    }

    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature, 'utf-8');
    const providedBuffer = Buffer.from(razorpay_signature, 'utf-8');

    const isAuthentic = expectedBuffer.length === providedBuffer.length && 
      crypto.timingSafeEqual(expectedBuffer, providedBuffer);

    // Ensure failed or invalid verification never marks a bill as paid
    if (!isAuthentic) {
      try {
        await Payment.create({
          bill: bill._id,
          resident: bill.resident?._id || bill.resident,
          amount: bill.totalAmount,
          gateway: 'Razorpay',
          gatewayOrderId: razorpay_order_id,
          gatewayPaymentId: razorpay_payment_id,
          status: 'Failed',
          paidAt: new Date()
        });
      } catch (logErr) {
        console.error('Failed to log failed payment attempt:', logErr);
      }
      return res.status(400).json({ message: 'Invalid payment signature. Verification failed.' });
    }

    // Payment verification succeeded: update bill
    bill.paymentStatus = 'Paid';
    bill.paidAt = new Date();
    bill.razorpayOrderId = razorpay_order_id;
    bill.razorpayPaymentId = razorpay_payment_id;
    bill.razorpaySignature = razorpay_signature;

    await bill.save();

    // Create a payment record for the remaining unpaid balance
    const existingSuccessPayments = await Payment.find({ bill: bill._id, status: 'Success' });
    const paidSoFar = existingSuccessPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const settledAmount = Math.max(0, Math.round(((bill.totalAmount || 0) - paidSoFar) * 100) / 100);

    const payment = new Payment({
      bill: bill._id,
      resident: bill.resident?._id || bill.resident,
      amount: settledAmount > 0 ? settledAmount : bill.totalAmount,
      gateway: 'Razorpay',
      gatewayOrderId: razorpay_order_id,
      gatewayPaymentId: razorpay_payment_id,
      status: 'Success',
      paidAt: new Date()
    });
    await payment.save();

    // Mark any active payment plan for this bill as Completed
    await PaymentPlan.updateMany(
      { bill: bill._id, status: 'Active' },
      { $set: { status: 'Completed', remainingBalance: 0, amountPaid: bill.totalAmount } }
    );

    // Dispatch verified payment notification to resident
    try {
      let targetUser = null;
      if (bill.resident && bill.resident.userId) {
        targetUser = bill.resident.userId;
      } else {
        const residentDoc = await Resident.findById(bill.resident).populate('userId');
        targetUser = residentDoc ? residentDoc.userId : null;
      }
      if (targetUser) {
        await notificationService.notifyPaymentVerified({
          bill,
          payment,
          user: targetUser
        });
      }
    } catch (notifErr) {
      console.error('Error dispatching payment verification notification:', notifErr);
    }

    res.status(200).json({ message: 'Payment successful and verified', bill });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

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
