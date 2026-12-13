const express = require('express');
const router = express.Router();
const backupController = require('../controllers/backupController');
const { authorizeRoles } = require('../middleware/authMiddleware');

// All backup operations are restricted strictly to authenticated administrators
router.use(authorizeRoles('admin'));

router.post('/', backupController.triggerManualBackup);
router.get('/', backupController.listBackups);
router.get('/:id/verify', backupController.verifyBackup);
router.post('/:id/restore-test', backupController.restoreTestBackup);
router.post('/:id/restore', backupController.restoreBackup);
router.get('/:id/download', backupController.downloadBackup);
router.delete('/:id', backupController.deleteBackup);

module.exports = router;

