const Notification = require('../models/Notification');
const User = require('../models/User');
const emailService = require('../services/emailService');
const smsService = require('../services/smsService');
const notificationService = require('../services/notificationService');

// 1. Get all notifications for the logged-in user
exports.getUserNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id || req.user.id })
      .sort({ createdAt: -1 })
      .limit(50);
    res.status(200).json(notifications);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 2. Mark notification as read
exports.markAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id || req.user.id },
      { read: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    res.status(200).json(notification);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 3. Mark all notifications as read for current user
exports.markAllAsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { user: req.user._id || req.user.id, read: false },
      { read: true }
    );
    res.status(200).json({ message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 4. Get notification preferences for current logged-in user
exports.getPreferences = async (req, res) => {
  try {
    const user = await User.findById(req.user._id || req.user.id).select('preferences phone email name');
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.status(200).json({
      email: user.email,
      phone: user.phone || '',
      preferences: {
        emailNotifications: user.preferences?.emailNotifications !== false,
        smsNotifications: user.preferences?.smsNotifications !== false
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 5. Update notification preferences for current user
exports.updatePreferences = async (req, res) => {
  try {
    const user = await User.findById(req.user._id || req.user.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const { emailNotifications, smsNotifications, phone } = req.body;

    if (!user.preferences) {
      user.preferences = {};
    }

    if (typeof emailNotifications === 'boolean') {
      user.preferences.emailNotifications = emailNotifications;
    }

    if (typeof smsNotifications === 'boolean') {
      user.preferences.smsNotifications = smsNotifications;
    }

    if (phone !== undefined) {
      user.phone = phone.trim();
    }

    await user.save();

    res.status(200).json({
      message: 'Notification preferences updated successfully',
      preferences: user.preferences,
      phone: user.phone
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 6. Test Email Delivery (Admin only)
exports.testEmailDelivery = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can test email configuration' });
    }

    const { to } = req.body;
    const recipient = to || req.user.email;

    const result = await emailService.sendEmail({
      to: recipient,
      subject: 'HostelPro - SMTP Configuration Test',
      text: 'This is a test notification confirming your HostelPro SMTP email integration is properly configured.',
      html: `
        <div style="font-family: sans-serif; padding: 20px;">
          <h2 style="color: #4f46e5;">HostelPro Email Test</h2>
          <p>This is a test message confirming your SMTP server settings are working properly.</p>
          <p><strong>Timestamp:</strong> ${new Date().toISOString()}</p>
        </div>
      `
    });

    if (result.success) {
      return res.status(200).json({ message: 'Test email dispatched successfully', result });
    } else {
      return res.status(400).json({ message: 'Failed to send test email', error: result.error, status: result.status });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 7. Test SMS Delivery (Admin only)
exports.testSmsDelivery = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can test SMS configuration' });
    }

    const { to } = req.body;
    if (!to) {
      return res.status(400).json({ message: 'Recipient phone number is required (E.164 format, e.g. +1234567890)' });
    }

    const result = await smsService.sendSMS({
      to,
      message: `HostelPro: SMS integration test dispatched at ${new Date().toLocaleTimeString()}.`
    });

    if (result.success) {
      return res.status(200).json({ message: 'Test SMS dispatched successfully', result });
    } else {
      return res.status(400).json({ message: 'Failed to send test SMS', error: result.error, status: result.status });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 8. Backward-compatible internal utility function
exports.createNotification = async (userId, title, message, type = 'info', relatedId = null, relatedModel = null) => {
  try {
    return await notificationService.sendNotification({
      userId,
      title,
      message,
      type,
      relatedId,
      relatedModel
    });
  } catch (error) {
    console.error('Failed to create notification', error);
  }
};
