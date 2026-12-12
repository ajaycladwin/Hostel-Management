const express = require('express');
const router = express.Router();
const billController = require('../controllers/billController');
const { authorizeRoles } = require('../middleware/authMiddleware');

// Creation, modification, deletion, and manual offline payment marking are restricted to Admin & Staff
router.post('/', authorizeRoles('admin', 'staff'), billController.createBill);
router.get('/', billController.getAllBills);
router.get('/payments/history', billController.getPaymentHistory);
router.get('/:id', billController.getBillById);
router.get('/resident/:residentId', billController.getBillsByResident);
router.put('/:id', authorizeRoles('admin', 'staff'), billController.updateBill);
router.patch('/:id/pay', authorizeRoles('admin', 'staff'), billController.payBill);
router.delete('/:id', authorizeRoles('admin', 'staff'), billController.deleteBill);

// Razorpay online payment order creation and signature verification
router.post('/:id/create-order', billController.createRazorpayOrder);
router.post('/:id/verify-payment', billController.verifyRazorpayPayment);

module.exports = router;
