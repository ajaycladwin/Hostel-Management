const express = require('express');
const router = express.Router();
const { getUsers, createUser, deleteUser } = require('../controllers/userController');
const { authorizeRoles } = require('../middleware/authMiddleware');

router.get('/', authorizeRoles('admin', 'staff'), getUsers);
router.post('/', authorizeRoles('admin'), createUser);
router.delete('/:id', authorizeRoles('admin'), deleteUser);

module.exports = router;
