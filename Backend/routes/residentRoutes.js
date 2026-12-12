const express = require('express');
const router = express.Router();
const {
  createResident,
  getResidents,
  getResidentById,
  updateResident,
  deleteResident,
  getResidentRoomHistory,
  getAllRoomHistory,
  getMyRoomHistory
} = require('../controllers/residentController');
const { authorizeRoles } = require('../middleware/authMiddleware');

// Room History routes (placed before generic /:id route)
router.get('/history/all', authorizeRoles('admin', 'staff'), getAllRoomHistory);
router.get('/my/room-history', getMyRoomHistory);
router.get('/:id/room-history', getResidentRoomHistory);

// Resident management operations
router.post('/', authorizeRoles('admin', 'staff'), createResident);
router.get('/', authorizeRoles('admin', 'staff'), getResidents);
router.get('/:id', getResidentById);
router.put('/:id', authorizeRoles('admin', 'staff'), updateResident);
router.delete('/:id', authorizeRoles('admin', 'staff'), deleteResident);

module.exports = router;
