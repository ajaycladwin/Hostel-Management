const mongoose = require('mongoose');

const roomHistorySchema = new mongoose.Schema({
  resident: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Resident',
    required: true
  },
  previousRoom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room'
  },
  previousRoomNumber: {
    type: String,
    default: null
  },
  newRoom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Room'
  },
  newRoomNumber: {
    type: String,
    default: null
  },
  action: {
    type: String,
    enum: ['Allocated', 'Transferred', 'Checked-Out'],
    required: true
  },
  reason: {
    type: String,
    default: 'Room allocation or transfer'
  },
  performedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  changeDate: {
    type: Date,
    default: Date.now
  }
}, { timestamps: true });

module.exports = mongoose.model('RoomHistory', roomHistorySchema);

