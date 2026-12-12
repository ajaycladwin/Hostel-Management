const express = require('express');
const router = express.Router();
const paymentPlanController = require('../controllers/paymentPlanController');
const { authorizeRoles } = require('../middleware/authMiddleware');

// Admin only can create, update or cancel payment plans
router.post('/', authorizeRoles('admin'), paymentPlanController.createPaymentPlan);
router.put('/:id', authorizeRoles('admin'), paymentPlanController.updatePaymentPlan);
router.put('/:id/cancel', authorizeRoles('admin'), paymentPlanController.cancelPaymentPlan);
router.patch('/:id/cancel', authorizeRoles('admin'), paymentPlanController.cancelPaymentPlan);

// View payment plans (Residents see only their own)
router.get('/', paymentPlanController.getPaymentPlans);
router.get('/:id', paymentPlanController.getPaymentPlanById);
router.get('/bill/:billId', paymentPlanController.getPaymentPlanByBill);

// Installment payment integration via Razorpay
router.post('/:id/installments/:installmentNumber/create-order', paymentPlanController.createInstallmentOrder);
router.post('/:id/installments/:installmentNumber/verify-payment', paymentPlanController.verifyInstallmentPayment);
router.post('/:id/installments/:installmentNumber/reminder', authorizeRoles('admin', 'staff'), paymentPlanController.sendInstallmentReminder);

module.exports = router;

