const express = require('express');
const router = express.Router();
const expenseController = require('../controllers/expenseController');
const { authorizeRoles } = require('../middleware/authMiddleware');

// All expense operations are restricted to administrators
// Staff and residents cannot create, modify, or access financial expense records
router.use(authorizeRoles('admin'));

router.post('/', expenseController.createExpense);
router.get('/', expenseController.getExpenses);
router.get('/summary', expenseController.getExpenseSummary);
router.get('/category-breakdown', expenseController.getCategoryBreakdown);
router.get('/export/csv', expenseController.exportExpensesCSV);
router.get('/:id', expenseController.getExpenseById);
router.put('/:id', expenseController.updateExpense);
router.patch('/:id', expenseController.updateExpense);
router.delete('/:id', expenseController.deleteExpense);

module.exports = router;

