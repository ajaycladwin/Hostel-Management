const mongoose = require('mongoose');
const Resident = require('../models/Resident');
const RoomHistory = require('../models/RoomHistory');
const User = require('../models/User');

// Helper to translate Mongoose/Mongo errors into clear 4xx responses
function handleResidentError(res, error) {
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0] || 'field';
    return res.status(400).json({ message: `Duplicate value for ${field}: record already exists` });
  }
  if (error.name === 'ValidationError') {
    const messages = Object.values(error.errors).map(e => e.message);
    return res.status(400).json({ message: messages.join(', ') });
  }
  if (error.name === 'CastError') {
    return res.status(400).json({ message: `Invalid value for ${error.path || 'field'}` });
  }
  return res.status(500).json({ message: 'Server error', error: error.message });
}

// Create a resident (Admin & Staff)
const createResident = async (req, res) => {
  try {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      return res.status(403).json({ message: 'Access denied: Only administrators and staff can create residents' });
    }

    const {
      userId,
      registerNumber,
      phone,
      department,
      year,
      guardianName,
      guardianPhone,
      emergencyContact,
      status
    } = req.body || {};

    if (!userId || typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'A valid linked user account is required' });
    }

    const cleanReg = typeof registerNumber === 'string' ? registerNumber.trim() : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    const cleanDept = typeof department === 'string' ? department.trim() : '';

    if (!cleanReg) {
      return res.status(400).json({ message: 'Register number is required' });
    }
    if (!cleanPhone) {
      return res.status(400).json({ message: 'Phone number is required' });
    }
    if (!cleanDept) {
      return res.status(400).json({ message: 'Department is required' });
    }

    const parsedYear = Number(year);
    if (
      year === undefined ||
      year === null ||
      year === '' ||
      !Number.isFinite(parsedYear) ||
      !Number.isInteger(parsedYear) ||
      parsedYear < 1 ||
      parsedYear > 10
    ) {
      return res.status(400).json({ message: 'Year must be a valid whole number between 1 and 10 (e.g. 1, 2, 3, 4)' });
    }

    if (status !== undefined && !['Active', 'Checked-Out'].includes(status)) {
      return res.status(400).json({ message: 'Status must be Active or Checked-Out' });
    }

    const linkedUser = await User.findById(userId);
    if (!linkedUser) {
      return res.status(404).json({ message: 'Linked user account not found' });
    }

    const existingForUser = await Resident.findOne({ userId });
    if (existingForUser) {
      return res.status(400).json({ message: 'A resident profile already exists for this user account' });
    }

    const escapedReg = cleanReg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existingResident = await Resident.findOne({
      registerNumber: { $regex: new RegExp(`^${escapedReg}$`, 'i') }
    });
    if (existingResident) {
      return res.status(400).json({ message: 'Resident with this register number already exists' });
    }

    const resident = new Resident({
      userId,
      registerNumber: cleanReg,
      phone: cleanPhone,
      department: cleanDept,
      year: parsedYear,
      guardianName: typeof guardianName === 'string' ? guardianName.trim() : '',
      guardianPhone: typeof guardianPhone === 'string' ? guardianPhone.trim() : '',
      emergencyContact: typeof emergencyContact === 'string' ? emergencyContact.trim() : '',
      status: status || 'Active'
    });

    const savedResident = await resident.save();
    await savedResident.populate('userId', 'name email role');
    res.status(201).json(savedResident);
  } catch (error) {
    return handleResidentError(res, error);
  }
};

// Get all residents (Admin & Staff)
const getResidents = async (req, res) => {
  try {
    const residents = await Resident.find()
      .populate('userId', 'name email role')
      .populate('room', 'roomNumber block floor');
    res.status(200).json(residents);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Get resident by ID
// Admin and Staff: view any resident
// Resident: can view only their own resident profile
const getResidentById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid resident ID' });
    }

    const resident = await Resident.findById(req.params.id)
      .populate('userId', 'name email role')
      .populate('room', 'roomNumber block floor');
    if (!resident) {
      return res.status(404).json({ message: 'Resident not found' });
    }

    if (req.user && req.user.role === 'resident') {
      const userResident = await Resident.findOne({ userId: req.user._id });
      if (!userResident || userResident._id.toString() !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only view your own resident profile' });
      }
    }

    res.status(200).json(resident);
  } catch (error) {
    return handleResidentError(res, error);
  }
};

// Update resident (Admin & Staff)
const updateResident = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid resident ID' });
    }

    const existing = await Resident.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Resident not found' });
    }

    const {
      userId,
      registerNumber,
      phone,
      department,
      year,
      guardianName,
      guardianPhone,
      emergencyContact,
      status
    } = req.body || {};

    const updates = {};

    if (userId !== undefined) {
      if (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ message: 'Invalid user account ID' });
      }
      const linkedUser = await User.findById(userId);
      if (!linkedUser) {
        return res.status(404).json({ message: 'Linked user account not found' });
      }
      const duplicateUserProfile = await Resident.findOne({ userId, _id: { $ne: req.params.id } });
      if (duplicateUserProfile) {
        return res.status(400).json({ message: 'A resident profile already exists for this user account' });
      }
      updates.userId = userId;
    }

    if (registerNumber !== undefined) {
      const cleanReg = typeof registerNumber === 'string' ? registerNumber.trim() : '';
      if (!cleanReg) {
        return res.status(400).json({ message: 'Register number cannot be empty' });
      }
      const escapedReg = cleanReg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const dupReg = await Resident.findOne({
        registerNumber: { $regex: new RegExp(`^${escapedReg}$`, 'i') },
        _id: { $ne: req.params.id }
      });
      if (dupReg) {
        return res.status(400).json({ message: 'Resident with this register number already exists' });
      }
      updates.registerNumber = cleanReg;
    }

    if (phone !== undefined) {
      const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
      if (!cleanPhone) {
        return res.status(400).json({ message: 'Phone number cannot be empty' });
      }
      updates.phone = cleanPhone;
    }

    if (department !== undefined) {
      const cleanDept = typeof department === 'string' ? department.trim() : '';
      if (!cleanDept) {
        return res.status(400).json({ message: 'Department cannot be empty' });
      }
      updates.department = cleanDept;
    }

    if (year !== undefined) {
      const parsedYear = Number(year);
      if (
        year === '' ||
        year === null ||
        !Number.isFinite(parsedYear) ||
        !Number.isInteger(parsedYear) ||
        parsedYear < 1 ||
        parsedYear > 10
      ) {
        return res.status(400).json({ message: 'Year must be a valid whole number between 1 and 10 (e.g. 1, 2, 3, 4)' });
      }
      updates.year = parsedYear;
    }

    if (guardianName !== undefined) updates.guardianName = typeof guardianName === 'string' ? guardianName.trim() : '';
    if (guardianPhone !== undefined) updates.guardianPhone = typeof guardianPhone === 'string' ? guardianPhone.trim() : '';
    if (emergencyContact !== undefined) updates.emergencyContact = typeof emergencyContact === 'string' ? emergencyContact.trim() : '';

    if (status !== undefined) {
      if (!['Active', 'Checked-Out'].includes(status)) {
        return res.status(400).json({ message: 'Status must be Active or Checked-Out' });
      }
      updates.status = status;
    }

    const resident = await Resident.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    )
      .populate('userId', 'name email role')
      .populate('room', 'roomNumber block floor');

    res.status(200).json(resident);
  } catch (error) {
    return handleResidentError(res, error);
  }
};

// Delete resident (Admin & Staff)
const deleteResident = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid resident ID' });
    }

    const resident = await Resident.findByIdAndDelete(req.params.id);
    if (!resident) {
      return res.status(404).json({ message: 'Resident not found' });
    }
    res.status(200).json({ message: 'Resident deleted successfully' });
  } catch (error) {
    return handleResidentError(res, error);
  }
};

// Get room history for a specific resident
// Admin and Staff: view history for any resident
// Resident: view only their own room history (rejects tampering with ID)
const getResidentRoomHistory = async (req, res) => {
  try {
    const residentId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(residentId)) {
      return res.status(400).json({ message: 'Invalid resident ID' });
    }

    if (req.user && req.user.role === 'resident') {
      const userResident = await Resident.findOne({ userId: req.user._id });
      if (!userResident || userResident._id.toString() !== residentId) {
        return res.status(403).json({ message: 'Access denied: You cannot view another resident\'s room history' });
      }
    }

    const history = await RoomHistory.find({ resident: residentId })
      .populate('performedBy', 'name email role')
      .populate('previousRoom', 'roomNumber block floor')
      .populate('newRoom', 'roomNumber block floor')
      .sort({ changeDate: -1, createdAt: -1 });

    res.status(200).json(history);
  } catch (error) {
    return handleResidentError(res, error);
  }
};

// Get room history across all residents (Admin and Staff only)
const getAllRoomHistory = async (req, res) => {
  try {
    const history = await RoomHistory.find()
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('performedBy', 'name email role')
      .populate('previousRoom', 'roomNumber block floor')
      .populate('newRoom', 'roomNumber block floor')
      .sort({ changeDate: -1, createdAt: -1 });

    res.status(200).json(history);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Get current logged-in resident's own room history
const getMyRoomHistory = async (req, res) => {
  try {
    const resident = await Resident.findOne({ userId: req.user._id });
    if (!resident) {
      return res.status(200).json([]);
    }

    const history = await RoomHistory.find({ resident: resident._id })
      .populate('performedBy', 'name email role')
      .populate('previousRoom', 'roomNumber block floor')
      .populate('newRoom', 'roomNumber block floor')
      .sort({ changeDate: -1, createdAt: -1 });

    res.status(200).json(history);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

module.exports = {
  createResident,
  getResidents,
  getResidentById,
  updateResident,
  deleteResident,
  getResidentRoomHistory,
  getAllRoomHistory,
  getMyRoomHistory
};
