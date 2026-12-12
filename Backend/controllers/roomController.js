const Room = require('../models/Room');
const Resident = require('../models/Resident');
const RoomHistory = require('../models/RoomHistory');
const User = require('../models/User');
const notificationService = require('../services/notificationService');

// Create room
const createRoom = async (req, res) => {
  try {
    const existingRoom = await Room.findOne({ roomNumber: req.body.roomNumber });
    if (existingRoom) {
      return res.status(400).json({ message: 'Room with this number already exists' });
    }

    const room = new Room(req.body);
    const savedRoom = await room.save();
    res.status(201).json(savedRoom);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Get all rooms
const getRooms = async (req, res) => {
  try {
    const rooms = await Room.find().populate('residents', 'registerNumber phone');
    res.status(200).json(rooms);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Get available rooms
const getAvailableRooms = async (req, res) => {
  try {
    const rooms = await Room.find({ status: 'Available' }).populate('residents', 'registerNumber phone');
    res.status(200).json(rooms);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Update room
const updateRoom = async (req, res) => {
  try {
    const room = await Room.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }
    res.status(200).json(room);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Delete room
const deleteRoom = async (req, res) => {
  try {
    const room = await Room.findByIdAndDelete(req.params.id);
    if (!room) {
      return res.status(404).json({ message: 'Room not found' });
    }
    res.status(200).json({ message: 'Room deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Allocate a resident to a room or transfer to another room
const allocateRoom = async (req, res) => {
  try {
    const { roomId, residentId, reason } = req.body;

    if (!roomId || !residentId) {
      return res.status(400).json({ message: 'Room ID and Resident ID are required' });
    }

    const newRoom = await Room.findById(roomId);
    if (!newRoom) return res.status(404).json({ message: 'Target room not found' });

    if (newRoom.status === 'Maintenance') {
      return res.status(400).json({ message: 'Target room is under maintenance' });
    }

    // Check available capacity
    if (newRoom.occupied >= newRoom.capacity) {
      return res.status(400).json({ message: 'Room capacity exceeded. No vacancy available in this room.' });
    }

    const resident = await Resident.findById(residentId);
    if (!resident) return res.status(404).json({ message: 'Resident not found' });

    // Check if resident is already in this room
    if (resident.room && resident.room.toString() === roomId.toString()) {
      return res.status(400).json({ message: 'Resident is already allocated to this room' });
    }
    if (newRoom.residents.some(id => id.toString() === residentId.toString())) {
      return res.status(400).json({ message: 'Resident is already listed in this room' });
    }

    const isTransfer = !!resident.room;
    let oldRoom = null;
    let oldRoomSnapshot = null;
    const newRoomSnapshot = {
      residents: [...newRoom.residents],
      occupied: newRoom.occupied,
      status: newRoom.status
    };
    const residentSnapshot = {
      room: resident.room,
      status: resident.status
    };

    try {
      if (isTransfer) {
        // Room Transfer: handle old room occupancy update
        oldRoom = await Room.findById(resident.room);
        if (oldRoom) {
          oldRoomSnapshot = {
            residents: [...oldRoom.residents],
            occupied: oldRoom.occupied,
            status: oldRoom.status
          };
          oldRoom.residents = oldRoom.residents.filter(id => id.toString() !== residentId.toString());
          oldRoom.occupied = Math.max(0, oldRoom.occupied - 1);
          if (oldRoom.status === 'Full' && oldRoom.occupied < oldRoom.capacity) {
            oldRoom.status = 'Available';
          }
          await oldRoom.save();
        }
      }

      // Update New Room
      newRoom.residents.push(residentId);
      newRoom.occupied += 1;
      if (newRoom.occupied >= newRoom.capacity) {
        newRoom.status = 'Full';
      }
      await newRoom.save();

      // Update Resident
      resident.room = newRoom._id;
      resident.status = 'Active';
      await resident.save();

      // Record Room History entry
      const historyEntry = new RoomHistory({
        resident: resident._id,
        previousRoom: oldRoom ? oldRoom._id : null,
        previousRoomNumber: oldRoom ? oldRoom.roomNumber : null,
        newRoom: newRoom._id,
        newRoomNumber: newRoom.roomNumber,
        action: isTransfer ? 'Transferred' : 'Allocated',
        reason: reason || (isTransfer ? 'Room transfer' : 'Initial room allocation'),
        performedBy: req.user._id,
        changeDate: new Date()
      });
      await historyEntry.save();

      // Dispatch room allocation/transfer notification
      try {
        const resDoc = await Resident.findById(resident._id).populate('userId');
        if (resDoc && resDoc.userId) {
          await notificationService.notifyRoomChange({
            user: resDoc.userId,
            action: isTransfer ? 'Transferred' : 'Allocated',
            previousRoom: oldRoom ? oldRoom.roomNumber : null,
            newRoom: newRoom.roomNumber,
            block: newRoom.block,
            floor: newRoom.floor,
            reason: historyEntry.reason,
            historyId: historyEntry._id
          });
        }
      } catch (notifErr) {
        console.error('Failed to dispatch room change notification:', notifErr);
      }

      res.status(200).json({
        message: isTransfer ? 'Resident transferred successfully' : 'Room allocated successfully',
        room: newRoom,
        previousRoom: oldRoom,
        history: historyEntry
      });
    } catch (txErr) {
      // Safe rollback if any mutation fails mid-operation
      try {
        if (oldRoom && oldRoomSnapshot) {
          oldRoom.residents = oldRoomSnapshot.residents;
          oldRoom.occupied = oldRoomSnapshot.occupied;
          oldRoom.status = oldRoomSnapshot.status;
          await oldRoom.save();
        }
        newRoom.residents = newRoomSnapshot.residents;
        newRoom.occupied = newRoomSnapshot.occupied;
        newRoom.status = newRoomSnapshot.status;
        await newRoom.save();
        resident.room = residentSnapshot.room;
        resident.status = residentSnapshot.status;
        await resident.save();
      } catch (rollbackErr) {
        console.error('Room allocation rollback failed:', rollbackErr);
      }
      throw txErr;
    }
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// Checkout a resident from a room
const checkoutRoom = async (req, res) => {
  try {
    const { roomId, residentId, reason } = req.body;
    const room = await Room.findById(roomId);
    if (!room) return res.status(404).json({ message: 'Room not found' });

    // Check if resident is in this room
    if (!room.residents.some(id => id.toString() === residentId.toString())) {
      return res.status(400).json({ message: 'Resident is not allocated to this room' });
    }

    // Update Room
    room.residents = room.residents.filter(id => id.toString() !== residentId.toString());
    room.occupied = Math.max(0, room.occupied - 1);
    if (room.status === 'Full' && room.occupied < room.capacity) {
      room.status = 'Available';
    }
    await room.save();

    // Update Resident
    const resident = await Resident.findById(residentId);
    if (resident) {
      resident.room = null;
      resident.status = 'Checked-Out';
      await resident.save();
    }

    // Record persistent check-out event in RoomHistory
    const historyEntry = new RoomHistory({
      resident: residentId,
      previousRoom: room._id,
      previousRoomNumber: room.roomNumber,
      newRoom: null,
      newRoomNumber: null,
      action: 'Checked-Out',
      reason: reason || 'Resident checkout',
      performedBy: req.user._id,
      changeDate: new Date()
    });
    await historyEntry.save();

    // Dispatch room checkout notification
    try {
      const resDoc = await Resident.findById(residentId).populate('userId');
      if (resDoc && resDoc.userId) {
        await notificationService.notifyRoomChange({
          user: resDoc.userId,
          action: 'Checked-Out',
          previousRoom: room.roomNumber,
          newRoom: null,
          reason: historyEntry.reason,
          historyId: historyEntry._id
        });
      }
    } catch (notifErr) {
      console.error('Failed to dispatch room checkout notification:', notifErr);
    }

    res.status(200).json({
      message: 'Checkout successful and room history recorded',
      room,
      history: historyEntry
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

module.exports = {
  createRoom,
  getRooms,
  getAvailableRooms,
  updateRoom,
  deleteRoom,
  allocateRoom,
  checkoutRoom
};
