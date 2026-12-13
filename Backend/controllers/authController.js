const User = require('../models/User');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const notificationService = require('../services/notificationService');

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

exports.register = async (req, res) => {
  try {
    const { name, email, password, role } = req.body || {};

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Name, email, and password must be valid text values' });
    }

    const trimmedName = name.trim();
    const normalizedEmail = email.toLowerCase().trim();

    if (!trimmedName || !normalizedEmail || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    // Role validation: Public registration must never allow choosing 'admin' or non-resident roles.
    if (role !== undefined && role !== null && role !== '') {
      if (typeof role !== 'string' || role.toLowerCase().trim() !== 'resident') {
        return res.status(400).json({ message: 'Public registration only allows creating resident accounts' });
      }
    }

    const userExists = await User.findOne({ email: normalizedEmail });
    if (userExists) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Public registration always creates a resident account
    const user = await User.create({
      name: trimmedName,
      email: normalizedEmail,
      password: hashedPassword,
      role: 'resident'
    });

    if (user) {
      res.status(201).json({
        token: generateToken(user._id),
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role
        }
      });
      setImmediate(() => {
        notificationService.notifyAccountEvent({
          user,
          title: 'Welcome to HostelPro',
          message: 'Your resident account has been created successfully.'
        }).catch(error => console.error('[RegistrationNotification] Dispatch failed:', error.message));
      });
    } else {
      res.status(400).json({ message: 'Invalid user data' });
    }
  } catch (error) {
    if (error.name === 'ValidationError' || error.code === 11000) {
      return res.status(400).json({ message: error.code === 11000 ? 'User already exists' : error.message });
    }
    res.status(500).json({ message: error.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Email and password must be valid text values' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    if (!normalizedEmail || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: normalizedEmail });

    if (user && (await bcrypt.compare(password, user.password))) {
      res.json({
        token: generateToken(user._id),
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: user.phone || '',
          preferences: user.preferences || { emailNotifications: true, smsNotifications: true }
        }
      });
    } else {
      res.status(401).json({ message: 'Invalid email or password' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    if (user) {
      res.json(user);
    } else {
      res.status(404).json({ message: 'User not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Prevent users from modifying their own role through profile updates
    if (req.body.role && req.body.role !== user.role) {
      return res.status(400).json({ message: 'Modifying role through profile updates is not permitted' });
    }

    if (req.body.name) {
      user.name = req.body.name.trim();
    }

    if (req.body.phone !== undefined) {
      user.phone = req.body.phone.trim();
    }

    if (req.body.preferences) {
      if (!user.preferences) user.preferences = {};
      if (typeof req.body.preferences.emailNotifications === 'boolean') {
        user.preferences.emailNotifications = req.body.preferences.emailNotifications;
      }
      if (typeof req.body.preferences.smsNotifications === 'boolean') {
        user.preferences.smsNotifications = req.body.preferences.smsNotifications;
      }
    }

    if (req.body.password) {
      const salt = await bcrypt.genSalt(10);
      user.password = await bcrypt.hash(req.body.password, salt);
    }

    await user.save();

    res.status(200).json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone || '',
      preferences: user.preferences || { emailNotifications: true, smsNotifications: true }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
