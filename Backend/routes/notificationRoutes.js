const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

router.use(protect); // Ensure user is logged in for all notification routes

router.get('/admin/history', authorizeRoles('admin'), notificationController.getAdminNotificationHistory);
router.get('/', notificationController.getUserNotifications);
router.patch('/read-all', notificationController.markAllAsRead);
router.patch('/:id/read', notificationController.markAsRead);

// User notification preferences
router.get('/preferences', notificationController.getPreferences);
router.put('/preferences', notificationController.updatePreferences);
router.patch('/preferences', notificationController.updatePreferences);

// Provider diagnostics & testing (Admin only)
router.post('/test-email', authorizeRoles('admin'), notificationController.testEmailDelivery);
router.post('/test-sms', authorizeRoles('admin'), notificationController.testSmsDelivery);

module.exports = router;
