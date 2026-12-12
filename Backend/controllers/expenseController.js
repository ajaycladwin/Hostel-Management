const Expense = require('../models/Expense');
const mongoose = require('mongoose');

const allowedCategories = [
  'Maintenance',
  'Electricity',
  'Water',
  'Staff Salary',
  'Supplies',
  'Food',
  'Repairs',
  'Other'
];

// 1. Create a new expense (Admin only)
exports.createExpense = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can create expense records' });
    }

    const {
      title,
      description,
      amount,
      category,
      date,
      paymentMethod,
      referenceNumber
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ message: 'Expense title is required' });
    }

    if (amount === undefined || amount === null || typeof amount !== 'number' || isNaN(amount) || amount <= 0) {
      return res.status(400).json({ message: 'Expense amount must be a positive number greater than 0' });
    }

    if (!category || !allowedCategories.includes(category)) {
      return res.status(400).json({
        message: `Invalid expense category. Allowed categories are: ${allowedCategories.join(', ')}`
      });
    }

    const expenseDate = date ? new Date(date) : new Date();
    if (isNaN(expenseDate.getTime())) {
      return res.status(400).json({ message: 'Invalid expense date format' });
    }

    const expense = new Expense({
      title: title.trim(),
      description: description ? description.trim() : '',
      amount: Math.round(amount * 100) / 100,
      category,
      date: expenseDate,
      paymentMethod: paymentMethod || 'Cash',
      referenceNumber: referenceNumber ? referenceNumber.trim() : '',
      createdBy: req.user._id
    });

    await expense.save();
    await expense.populate('createdBy', 'name email role');

    res.status(201).json(expense);
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ message: messages.join(', ') });
    }
    res.status(500).json({ message: error.message });
  }
};

// 2. Get list of expenses with filtering and search
exports.getExpenses = async (req, res) => {
  try {
    // Only administrators can view global expense records
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can access expense records' });
    }

    const {
      search,
      category,
      startDate,
      endDate,
      sortBy = 'date',
      sortOrder = 'desc',
      page = 1,
      limit = 50
    } = req.query;

    const query = {};

    // Filter by category
    if (category && category !== 'All') {
      query.category = category;
    }

    // Filter by date range
    if (startDate || endDate) {
      query.date = {};
      if (startDate) {
        const start = new Date(startDate);
        if (!isNaN(start.getTime())) {
          start.setHours(0, 0, 0, 0);
          query.date.$gte = start;
        }
      }
      if (endDate) {
        const end = new Date(endDate);
        if (!isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          query.date.$lte = end;
        }
      }
    }

    // Search by title or description
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      query.$or = [
        { title: regex },
        { description: regex },
        { referenceNumber: regex }
      ];
    }

    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'asc' ? 1 : -1;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = limit === 'all' ? 0 : Math.max(1, parseInt(limit, 10) || 50);

    const totalCount = await Expense.countDocuments(query);

    let expensesQuery = Expense.find(query)
      .populate('createdBy', 'name email role')
      .sort(sortOptions);

    if (limitNum > 0) {
      expensesQuery = expensesQuery.skip((pageNum - 1) * limitNum).limit(limitNum);
    }

    const expenses = await expensesQuery;

    // Calculate total amount for the filtered query
    const totalAmountResult = await Expense.aggregate([
      { $match: query },
      { $group: { _id: null, totalAmount: { $sum: '$amount' } } }
    ]);
    const totalAmount = totalAmountResult.length > 0 ? Math.round(totalAmountResult[0].totalAmount * 100) / 100 : 0;

    res.status(200).json({
      expenses,
      totalCount,
      totalAmount,
      page: pageNum,
      totalPages: limitNum > 0 ? Math.ceil(totalCount / limitNum) : 1
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 3. Get single expense by ID
exports.getExpenseById = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can access expense details' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid expense ID' });
    }

    const expense = await Expense.findById(req.params.id).populate('createdBy', 'name email role');
    if (!expense) {
      return res.status(404).json({ message: 'Expense record not found' });
    }

    res.status(200).json(expense);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 4. Update expense by ID (Admin only)
exports.updateExpense = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can modify expense records' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid expense ID' });
    }

    const expense = await Expense.findById(req.params.id);
    if (!expense) {
      return res.status(404).json({ message: 'Expense record not found' });
    }

    const {
      title,
      description,
      amount,
      category,
      date,
      paymentMethod,
      referenceNumber
    } = req.body;

    if (title !== undefined) {
      if (!title || !title.trim()) {
        return res.status(400).json({ message: 'Expense title cannot be empty' });
      }
      expense.title = title.trim();
    }

    if (description !== undefined) {
      expense.description = description ? description.trim() : '';
    }

    if (amount !== undefined) {
      if (typeof amount !== 'number' || isNaN(amount) || amount <= 0) {
        return res.status(400).json({ message: 'Expense amount must be a positive number greater than 0' });
      }
      expense.amount = Math.round(amount * 100) / 100;
    }

    if (category !== undefined) {
      if (!allowedCategories.includes(category)) {
        return res.status(400).json({
          message: `Invalid expense category. Allowed categories are: ${allowedCategories.join(', ')}`
        });
      }
      expense.category = category;
    }

    if (date !== undefined) {
      const parsedDate = new Date(date);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ message: 'Invalid expense date format' });
      }
      expense.date = parsedDate;
    }

    if (paymentMethod !== undefined) {
      expense.paymentMethod = paymentMethod;
    }

    if (referenceNumber !== undefined) {
      expense.referenceNumber = referenceNumber ? referenceNumber.trim() : '';
    }

    await expense.save();
    await expense.populate('createdBy', 'name email role');

    res.status(200).json(expense);
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ message: messages.join(', ') });
    }
    res.status(500).json({ message: error.message });
  }
};

// 5. Delete expense (Admin only)
exports.deleteExpense = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can delete expense records' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid expense ID' });
    }

    const expense = await Expense.findById(req.params.id);
    if (!expense) {
      return res.status(404).json({ message: 'Expense record not found' });
    }

    await Expense.findByIdAndDelete(req.params.id);

    res.status(200).json({ message: 'Expense record deleted successfully', id: req.params.id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 6. Get expense summary (Admin only)
exports.getExpenseSummary = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can view expense summaries' });
    }

    const now = new Date();
    const startOfCurrentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const [
      totalResult,
      currentMonthResult,
      lastMonthResult,
      totalCount,
      categoryResult,
      recentExpenses
    ] = await Promise.all([
      Expense.aggregate([{ $group: { _id: null, total: { $sum: '$amount' } } }]),
      Expense.aggregate([
        { $match: { date: { $gte: startOfCurrentMonth } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Expense.aggregate([
        { $match: { date: { $gte: startOfLastMonth, $lte: endOfLastMonth } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Expense.countDocuments(),
      Expense.aggregate([
        { $group: { _id: '$category', totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { totalAmount: -1 } }
      ]),
      Expense.find().sort({ date: -1 }).limit(5).populate('createdBy', 'name email')
    ]);

    const totalExpenses = totalResult.length > 0 ? Math.round(totalResult[0].total * 100) / 100 : 0;
    const currentMonthExpenses = currentMonthResult.length > 0 ? Math.round(currentMonthResult[0].total * 100) / 100 : 0;
    const lastMonthExpenses = lastMonthResult.length > 0 ? Math.round(lastMonthResult[0].total * 100) / 100 : 0;

    const categoryBreakdown = categoryResult.map(c => ({
      category: c._id,
      amount: Math.round(c.totalAmount * 100) / 100,
      count: c.count,
      percentage: totalExpenses > 0 ? Math.round((c.totalAmount / totalExpenses) * 1000) / 10 : 0
    }));

    res.status(200).json({
      totalExpenses,
      currentMonthExpenses,
      lastMonthExpenses,
      totalCount,
      categoryBreakdown,
      recentExpenses
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 7. Get category breakdown
exports.getCategoryBreakdown = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can view expense category breakdown' });
    }

    const { startDate, endDate } = req.query;
    const match = {};

    if (startDate || endDate) {
      match.date = {};
      if (startDate) {
        const start = new Date(startDate);
        if (!isNaN(start.getTime())) {
          start.setHours(0, 0, 0, 0);
          match.date.$gte = start;
        }
      }
      if (endDate) {
        const end = new Date(endDate);
        if (!isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          match.date.$lte = end;
        }
      }
    }

    const categoryResult = await Expense.aggregate([
      { $match: match },
      { $group: { _id: '$category', totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { totalAmount: -1 } }
    ]);

    const total = categoryResult.reduce((sum, item) => sum + item.totalAmount, 0);

    const breakdown = categoryResult.map(item => ({
      category: item._id,
      totalAmount: Math.round(item.totalAmount * 100) / 100,
      count: item.count,
      percentage: total > 0 ? Math.round((item.totalAmount / total) * 1000) / 10 : 0
    }));

    res.status(200).json(breakdown);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 8. Export expenses to CSV
exports.exportExpensesCSV = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can export expense records' });
    }

    const { category, startDate, endDate, search } = req.query;
    const query = {};

    if (category && category !== 'All') {
      query.category = category;
    }

    if (startDate || endDate) {
      query.date = {};
      if (startDate) {
        const start = new Date(startDate);
        if (!isNaN(start.getTime())) {
          start.setHours(0, 0, 0, 0);
          query.date.$gte = start;
        }
      }
      if (endDate) {
        const end = new Date(endDate);
        if (!isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          query.date.$lte = end;
        }
      }
    }

    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      query.$or = [
        { title: regex },
        { description: regex },
        { referenceNumber: regex }
      ];
    }

    const expenses = await Expense.find(query)
      .populate('createdBy', 'name email')
      .sort({ date: -1 });

    const headers = [
      'ID',
      'Title',
      'Category',
      'Amount',
      'Date',
      'Payment Method',
      'Reference Number',
      'Description',
      'Created By',
      'Created At'
    ];

    const escapeCsv = (str) => {
      if (str === null || str === undefined) return '""';
      const clean = String(str).replace(/"/g, '""');
      return `"${clean}"`;
    };

    const rows = expenses.map(exp => [
      escapeCsv(exp._id),
      escapeCsv(exp.title),
      escapeCsv(exp.category),
      exp.amount.toFixed(2),
      escapeCsv(new Date(exp.date).toISOString().split('T')[0]),
      escapeCsv(exp.paymentMethod || 'Cash'),
      escapeCsv(exp.referenceNumber || 'N/A'),
      escapeCsv(exp.description || ''),
      escapeCsv(exp.createdBy ? exp.createdBy.name : 'Unknown'),
      escapeCsv(exp.createdAt ? new Date(exp.createdAt).toISOString() : '')
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(r => r.join(','))
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="expenses_export.csv"');
    res.status(200).send(csvContent);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

