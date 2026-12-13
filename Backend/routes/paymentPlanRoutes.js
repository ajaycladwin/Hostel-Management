const express = require('express');
const router = express.Router();
const paymentPlanController = require('../controllers/paymentPlanController');
const internalPaymentController = require('../controllers/internalPaymentController');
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

// Resident installment payments are recorded by the internal academic simulation.
router.post('/:id/installments/:installmentNumber/pay', authorizeRoles('resident'), internalPaymentController.payInstallment);
router.post('/:id/installments/:installmentNumber/reminder', authorizeRoles('admin', 'staff'), paymentPlanController.sendInstallmentReminder);

module.exports = router;

