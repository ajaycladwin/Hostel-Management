const Maintenance = require('../models/Maintenance');
const Resident = require('../models/Resident');
const User = require('../models/User');
const { createNotification } = require('./notificationController');
const notificationService = require('../services/notificationService');

// Submit request
exports.createMaintenance = async (req, res) => {
  try {
    const data = { ...req.body };
    let resident = null;
    if (req.user.role === 'resident') {
      resident = await Resident.findOne({ userId: req.user.id });
      if (!resident) {
         return res.status(404).json({ message: 'Resident profile not found' });
      }
      data.resident = resident._id;
      data.room = resident.room;
    }
    const maintenance = new Maintenance(data);
    const savedMaintenance = await maintenance.save();
    
    // Notify admins/staff
    try {
      const staffUsers = await User.find({ role: { $in: ['admin', 'staff'] } });
      await notificationService.notifyMaintenanceSubmitted({
        maintenance: savedMaintenance,
        resident,
        staffUsers
      });
    } catch (err) {
      console.error('Failed to send notifications', err);
    }

    res.status(201).json(savedMaintenance);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get all requests
exports.getAllMaintenance = async (req, res) => {
  try {
    let query = {};
    if (req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id || req.user.id });
      if (!resident) {
        return res.status(200).json([]);
      }
      query = { resident: resident._id };
    }
    const maintenances = await Maintenance.find(query)
      .populate({ path: 'resident', populate: { path: 'userId', select: 'name email' } })
      .populate('room');
    res.status(200).json(maintenances);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get one request
exports.getMaintenanceById = async (req, res) => {
  try {
    const maintenance = await Maintenance.findById(req.params.id).populate('resident').populate('room');
    if (!maintenance) return res.status(404).json({ message: 'Maintenance request not found' });

    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id || req.user.id });
      const maintResidentId = maintenance.resident?._id ? maintenance.resident._id.toString() : maintenance.resident?.toString();
      if (!resident || maintResidentId !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only view your own maintenance requests' });
      }
    }

    res.status(200).json(maintenance);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update request
exports.updateMaintenance = async (req, res) => {
  try {
    const existing = await Maintenance.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Maintenance request not found' });

    let updates = { ...req.body };
    if (req.user && req.user.role === 'resident') {
      const resident = await Resident.findOne({ userId: req.user._id || req.user.id });
      if (!resident || existing.resident.toString() !== resident._id.toString()) {
        return res.status(403).json({ message: 'Access denied: You can only update your own maintenance requests' });
      }
      // Residents cannot alter workflow status or assigned staff
      delete updates.status;
      delete updates.assignedTo;
      delete updates.resident;
    }

    const maintenance = await Maintenance.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    );
    res.status(200).json(maintenance);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Update only status
exports.updateMaintenanceStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const maintenance = await Maintenance.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    ).populate('resident');
    if (!maintenance) return res.status(404).json({ message: 'Maintenance request not found' });
    
    // Notify resident
    try {
      if (maintenance.resident) {
        let userDoc = null;
        if (maintenance.resident.userId) {
          userDoc = await User.findById(maintenance.resident.userId);
        }
        if (userDoc) {
          await notificationService.notifyMaintenanceStatusUpdated({
            maintenance,
            user: userDoc,
            newStatus: status
          });
        }
      }
    } catch (err) {
      console.error('Failed to send notification', err);
    }

    res.status(200).json(maintenance);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Delete request
exports.deleteMaintenance = async (req, res) => {
  try {
    const maintenance = await Maintenance.findByIdAndDelete(req.params.id);
    if (!maintenance) return res.status(404).json({ message: 'Maintenance request not found' });
    res.status(200).json({ message: 'Maintenance request deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
