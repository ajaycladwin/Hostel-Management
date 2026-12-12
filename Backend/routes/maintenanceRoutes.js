const express = require('express');
const router = express.Router();
const maintenanceController = require('../controllers/maintenanceController');
const { authorizeRoles } = require('../middleware/authMiddleware');

router.post('/', maintenanceController.createMaintenance);
router.get('/', maintenanceController.getAllMaintenance);
router.get('/:id', maintenanceController.getMaintenanceById);
router.put('/:id', maintenanceController.updateMaintenance);
router.patch('/:id/status', authorizeRoles('admin', 'staff'), maintenanceController.updateMaintenanceStatus);
router.delete('/:id', authorizeRoles('admin', 'staff'), maintenanceController.deleteMaintenance);

module.exports = router;
