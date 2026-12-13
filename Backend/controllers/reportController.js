const Bill = require('../models/Bill');
const Room = require('../models/Room');
const Resident = require('../models/Resident');
const Maintenance = require('../models/Maintenance');
const Payment = require('../models/Payment');
const Expense = require('../models/Expense');

// Sum recorded academic payment entries while including legacy successful rows.
async function getVerifiedRevenue(dateFilter = {}) {
  // 1. Sum recorded payment entries.
  const paymentMatch = { status: { $in: ['Recorded', 'Success'] } };
  if (dateFilter.start || dateFilter.end) {
    paymentMatch.paidAt = {};
    if (dateFilter.start) paymentMatch.paidAt.$gte = dateFilter.start;
    if (dateFilter.end) paymentMatch.paidAt.$lte = dateFilter.end;
  }

  const paymentAgg = await Payment.aggregate([
    { $match: paymentMatch },
    { $group: { _id: null, total: { $sum: '$amount' } } }
  ]);
  const paymentRevenue = paymentAgg.length > 0 ? paymentAgg[0].total : 0;

  // 2. Add any legacy bills with paymentStatus === 'Paid' that have NO Payment records
  // to avoid double counting payments and bills
  const billsWithPaymentRecords = await Payment.distinct('bill');
  const billMatch = {
    paymentStatus: 'Paid',
    _id: { $nin: billsWithPaymentRecords }
  };
  if (dateFilter.start || dateFilter.end) {
    billMatch.paidAt = {};
    if (dateFilter.start) billMatch.paidAt.$gte = dateFilter.start;
    if (dateFilter.end) billMatch.paidAt.$lte = dateFilter.end;
  }

  const billAgg = await Bill.aggregate([
    { $match: billMatch },
    { $group: { _id: null, total: { $sum: '$totalAmount' } } }
  ]);
  const legacyBillRevenue = billAgg.length > 0 ? billAgg[0].total : 0;

  return Math.round((paymentRevenue + legacyBillRevenue) * 100) / 100;
}

// 1. Dashboard statistics
exports.getDashboardStats = async (req, res) => {
  try {
    const userRole = req.user.role;
    let stats = {};

    // Common stats
    const totalRooms = await Room.countDocuments();
    const rooms = await Room.find();
    let totalCapacity = 0;
    let totalOccupied = 0;
    let occupiedRooms = 0;
    
    rooms.forEach(r => {
      totalCapacity += r.capacity;
      totalOccupied += r.occupied;
      if (r.occupied > 0) occupiedRooms++;
    });
    
    stats.totalRooms = totalRooms;
    stats.occupiedRooms = occupiedRooms;
    stats.availableRooms = totalRooms - occupiedRooms;
    stats.occupancyRate = totalCapacity === 0 ? 0 : Math.round((totalOccupied / totalCapacity) * 100);

    // Staff & Admin stats
    if (userRole === 'admin' || userRole === 'staff') {
      stats.totalResidents = await Resident.countDocuments();
      stats.pendingMaintenance = await Maintenance.countDocuments({ status: 'Pending' });
    }

    // Admin-only financial stats (Staff and residents never receive sensitive financial data)
    if (userRole === 'admin') {
      const totalRevenue = await getVerifiedRevenue();
      
      const expenseAgg = await Expense.aggregate([
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);
      const totalExpenses = expenseAgg.length > 0 ? Math.round(expenseAgg[0].total * 100) / 100 : 0;
      const netProfit = Math.round((totalRevenue - totalExpenses) * 100) / 100;

      stats.totalRevenue = totalRevenue;
      stats.totalExpenses = totalExpenses;
      stats.netProfit = netProfit;
      stats.pendingBills = await Bill.countDocuments({ paymentStatus: { $in: ['Unpaid', 'Overdue'] } });
    }

    // Recent Maintenance
    let recentMaintenance = [];
    if (userRole === 'admin' || userRole === 'staff') {
      recentMaintenance = await Maintenance.find()
        .populate({ path: 'resident', populate: { path: 'userId', select: 'name' } })
        .populate('room', 'roomNumber')
        .sort({ createdAt: -1 })
        .limit(5);
    } else if (userRole === 'resident') {
      const residentDoc = await Resident.findOne({ userId: req.user._id });
      if (residentDoc) {
        recentMaintenance = await Maintenance.find({ resident: residentDoc._id })
          .populate('room', 'roomNumber')
          .sort({ createdAt: -1 })
          .limit(5);
      }
      stats.pendingBills = residentDoc
        ? await Bill.countDocuments({ resident: residentDoc._id, paymentStatus: { $in: ['Unpaid', 'Overdue', 'Partially Paid'] } })
        : 0;
      stats.pendingMaintenance = residentDoc
        ? await Maintenance.countDocuments({ resident: residentDoc._id, status: 'Pending' })
        : 0;
    }

    res.status(200).json({
      stats,
      recentMaintenance
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 2. Revenue report by month (Admin only)
exports.getRevenueReport = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can view revenue reports' });
    }

    // Recorded payment entries only
    const paymentsByMonth = await Payment.aggregate([
      { $match: { status: { $in: ['Recorded', 'Success'] }, paidAt: { $exists: true, $ne: null } } },
      {
        $group: {
          _id: {
            month: { $month: '$paidAt' },
            year: { $year: '$paidAt' }
          },
          revenue: { $sum: '$amount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Check legacy paid bills
    const billsWithPayment = await Payment.distinct('bill');
    const billsByMonth = await Bill.aggregate([
      {
        $match: {
          paymentStatus: 'Paid',
          paidAt: { $exists: true, $ne: null },
          _id: { $nin: billsWithPayment }
        }
      },
      {
        $group: {
          _id: {
            month: { $month: '$paidAt' },
            year: { $year: '$paidAt' }
          },
          revenue: { $sum: '$totalAmount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const map = new Map();

    paymentsByMonth.forEach(item => {
      const key = `${item._id.year}-${item._id.month}`;
      map.set(key, (map.get(key) || 0) + item.revenue);
    });

    billsByMonth.forEach(item => {
      const key = `${item._id.year}-${item._id.month}`;
      map.set(key, (map.get(key) || 0) + item.revenue);
    });

    const formattedRevenue = Array.from(map.entries()).map(([key, rev]) => {
      const [year, monthNum] = key.split('-');
      return {
        month: `${months[parseInt(monthNum, 10) - 1]} ${year}`,
        monthIndex: parseInt(monthNum, 10),
        year: parseInt(year, 10),
        revenue: Math.round(rev * 100) / 100
      };
    });

    res.status(200).json(formattedRevenue);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 3. Occupancy report
exports.getOccupancyReport = async (req, res) => {
  try {
    const rooms = await Room.find();
    let totalCapacity = 0;
    let totalOccupied = 0;
    
    rooms.forEach(r => {
      totalCapacity += r.capacity;
      totalOccupied += r.occupied;
    });
    
    const occupied = totalOccupied;
    const available = totalCapacity - totalOccupied;
    const occupancyRate = totalCapacity === 0 ? 0 : Math.round((totalOccupied / totalCapacity) * 100);

    res.status(200).json({
      occupied,
      available,
      occupancyRate
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 4. Maintenance report
exports.getMaintenanceReport = async (req, res) => {
  try {
    const maintenanceCounts = await Maintenance.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]);
    
    const result = {
      Pending: 0,
      "In Progress": 0,
      Completed: 0
    };
    
    maintenanceCounts.forEach(item => {
      if (result[item._id] !== undefined) {
        result[item._id] = item.count;
      }
    });

    res.status(200).json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 5. Complete Financial Summary (Admin only)
exports.getFinancialSummary = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can access financial reports' });
    }

    const { startDate, endDate } = req.query;
    const dateFilter = {};

    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        dateFilter.start = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        dateFilter.end = e;
      }
    }

    // 1. Total verified revenue
    const totalRevenue = await getVerifiedRevenue(dateFilter);

    // 2. Total expenses
    const expenseMatch = {};
    if (dateFilter.start || dateFilter.end) {
      expenseMatch.date = {};
      if (dateFilter.start) expenseMatch.date.$gte = dateFilter.start;
      if (dateFilter.end) expenseMatch.date.$lte = dateFilter.end;
    }

    const [expenseTotalAgg, expenseCount, categoryAgg] = await Promise.all([
      Expense.aggregate([
        { $match: expenseMatch },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Expense.countDocuments(expenseMatch),
      Expense.aggregate([
        { $match: expenseMatch },
        { $group: { _id: '$category', totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
        { $sort: { totalAmount: -1 } }
      ])
    ]);

    const totalExpenses = expenseTotalAgg.length > 0 ? Math.round(expenseTotalAgg[0].total * 100) / 100 : 0;
    const netProfit = Math.round((totalRevenue - totalExpenses) * 100) / 100;
    const profitMargin = totalRevenue > 0 ? Math.round(((totalRevenue - totalExpenses) / totalRevenue) * 1000) / 10 : 0;

    // 3. Category Breakdown
    const categoryBreakdown = categoryAgg.map(cat => ({
      category: cat._id,
      amount: Math.round(cat.totalAmount * 100) / 100,
      count: cat.count,
      percentage: totalExpenses > 0 ? Math.round((cat.totalAmount / totalExpenses) * 1000) / 10 : 0
    }));

    // 4. Monthly Breakdown of Revenue and Expenses
    const paymentMatch = { status: { $in: ['Recorded', 'Success'] } };
    if (dateFilter.start || dateFilter.end) {
      paymentMatch.paidAt = {};
      if (dateFilter.start) paymentMatch.paidAt.$gte = dateFilter.start;
      if (dateFilter.end) paymentMatch.paidAt.$lte = dateFilter.end;
    }

    const [monthlyPayments, monthlyExpensesAgg] = await Promise.all([
      Payment.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: {
              year: { $year: '$paidAt' },
              month: { $month: '$paidAt' }
            },
            revenue: { $sum: '$amount' }
          }
        }
      ]),
      Expense.aggregate([
        { $match: expenseMatch },
        {
          $group: {
            _id: {
              year: { $year: '$date' },
              month: { $month: '$date' }
            },
            expenses: { $sum: '$amount' }
          }
        }
      ])
    ]);

    // Check for legacy bills
    const billsWithPayment = await Payment.distinct('bill');
    const legacyBillMatch = {
      paymentStatus: 'Paid',
      _id: { $nin: billsWithPayment }
    };
    if (dateFilter.start || dateFilter.end) {
      legacyBillMatch.paidAt = {};
      if (dateFilter.start) legacyBillMatch.paidAt.$gte = dateFilter.start;
      if (dateFilter.end) legacyBillMatch.paidAt.$lte = dateFilter.end;
    }

    const monthlyLegacyBills = await Bill.aggregate([
      { $match: legacyBillMatch },
      {
        $group: {
          _id: {
            year: { $year: '$paidAt' },
            month: { $month: '$paidAt' }
          },
          revenue: { $sum: '$totalAmount' }
        }
      }
    ]);

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap = new Map();

    const getEntry = (year, month) => {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      if (!monthlyMap.has(key)) {
        monthlyMap.set(key, {
          key,
          year,
          monthIndex: month,
          monthName: months[month - 1],
          month: `${months[month - 1]} ${year}`,
          revenue: 0,
          expenses: 0,
          netProfit: 0
        });
      }
      return monthlyMap.get(key);
    };

    monthlyPayments.forEach(p => {
      if (p._id && p._id.year && p._id.month) {
        const entry = getEntry(p._id.year, p._id.month);
        entry.revenue += p.revenue;
      }
    });

    monthlyLegacyBills.forEach(b => {
      if (b._id && b._id.year && b._id.month) {
        const entry = getEntry(b._id.year, b._id.month);
        entry.revenue += b.revenue;
      }
    });

    monthlyExpensesAgg.forEach(e => {
      if (e._id && e._id.year && e._id.month) {
        const entry = getEntry(e._id.year, e._id.month);
        entry.expenses += e.expenses;
      }
    });

    const monthlyFinancials = Array.from(monthlyMap.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(entry => {
        const rev = Math.round(entry.revenue * 100) / 100;
        const exp = Math.round(entry.expenses * 100) / 100;
        return {
          month: entry.month,
          monthKey: entry.key,
          year: entry.year,
          monthIndex: entry.monthIndex,
          revenue: rev,
          expenses: exp,
          netProfit: Math.round((rev - exp) * 100) / 100
        };
      });

    res.status(200).json({
      totalRevenue,
      totalExpenses,
      netProfit,
      profitMargin,
      categoryBreakdown,
      monthlyFinancials,
      totalExpenseRecords: expenseCount
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 6. Export Financial Summary to CSV (Admin only)
exports.exportFinancialSummaryCSV = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Only administrators can export financial reports' });
    }

    const { startDate, endDate } = req.query;
    const dateFilter = {};

    if (startDate) {
      const s = new Date(startDate);
      if (!isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        dateFilter.start = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        dateFilter.end = e;
      }
    }

    const totalRevenue = await getVerifiedRevenue(dateFilter);

    const expenseMatch = {};
    if (dateFilter.start || dateFilter.end) {
      expenseMatch.date = {};
      if (dateFilter.start) expenseMatch.date.$gte = dateFilter.start;
      if (dateFilter.end) expenseMatch.date.$lte = dateFilter.end;
    }

    const expenseTotalAgg = await Expense.aggregate([
      { $match: expenseMatch },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalExpenses = expenseTotalAgg.length > 0 ? Math.round(expenseTotalAgg[0].total * 100) / 100 : 0;
    const netProfit = Math.round((totalRevenue - totalExpenses) * 100) / 100;

    const paymentMatch = { status: { $in: ['Recorded', 'Success'] } };
    if (dateFilter.start || dateFilter.end) {
      paymentMatch.paidAt = {};
      if (dateFilter.start) paymentMatch.paidAt.$gte = dateFilter.start;
      if (dateFilter.end) paymentMatch.paidAt.$lte = dateFilter.end;
    }

    const [monthlyPayments, monthlyExpensesAgg] = await Promise.all([
      Payment.aggregate([
        { $match: paymentMatch },
        {
          $group: {
            _id: {
              year: { $year: '$paidAt' },
              month: { $month: '$paidAt' }
            },
            revenue: { $sum: '$amount' }
          }
        }
      ]),
      Expense.aggregate([
        { $match: expenseMatch },
        {
          $group: {
            _id: {
              year: { $year: '$date' },
              month: { $month: '$date' }
            },
            expenses: { $sum: '$amount' }
          }
        }
      ])
    ]);

    const billsWithPayment = await Payment.distinct('bill');
    const legacyBillMatch = {
      paymentStatus: 'Paid',
      _id: { $nin: billsWithPayment }
    };
    if (dateFilter.start || dateFilter.end) {
      legacyBillMatch.paidAt = {};
      if (dateFilter.start) legacyBillMatch.paidAt.$gte = dateFilter.start;
      if (dateFilter.end) legacyBillMatch.paidAt.$lte = dateFilter.end;
    }

    const monthlyLegacyBills = await Bill.aggregate([
      { $match: legacyBillMatch },
      {
        $group: {
          _id: {
            year: { $year: '$paidAt' },
            month: { $month: '$paidAt' }
          },
          revenue: { $sum: '$totalAmount' }
        }
      }
    ]);

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap = new Map();

    const getEntry = (year, month) => {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      if (!monthlyMap.has(key)) {
        monthlyMap.set(key, {
          month: `${months[month - 1]} ${year}`,
          revenue: 0,
          expenses: 0
        });
      }
      return monthlyMap.get(key);
    };

    monthlyPayments.forEach(p => {
      if (p._id && p._id.year && p._id.month) {
        const entry = getEntry(p._id.year, p._id.month);
        entry.revenue += p.revenue;
      }
    });

    monthlyLegacyBills.forEach(b => {
      if (b._id && b._id.year && b._id.month) {
        const entry = getEntry(b._id.year, b._id.month);
        entry.revenue += b.revenue;
      }
    });

    monthlyExpensesAgg.forEach(e => {
      if (e._id && e._id.year && e._id.month) {
        const entry = getEntry(e._id.year, e._id.month);
        entry.expenses += e.expenses;
      }
    });

    const headers = ['Month / Period', 'Revenue ($)', 'Expenses ($)', 'Net Profit ($)', 'Profit Margin (%)'];
    const escapeCsv = (str) => `"${String(str).replace(/"/g, '""')}"`;

    const sortedEntries = Array.from(monthlyMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const rows = sortedEntries.map(([_, val]) => {
      const rev = Math.round(val.revenue * 100) / 100;
      const exp = Math.round(val.expenses * 100) / 100;
      const profit = Math.round((rev - exp) * 100) / 100;
      const margin = rev > 0 ? (Math.round((profit / rev) * 1000) / 10).toFixed(1) + '%' : '0.0%';
      return [
        escapeCsv(val.month),
        rev.toFixed(2),
        exp.toFixed(2),
        profit.toFixed(2),
        escapeCsv(margin)
      ];
    });

    // Overall summary row
    const overallMargin = totalRevenue > 0 ? (Math.round((netProfit / totalRevenue) * 1000) / 10).toFixed(1) + '%' : '0.0%';
    rows.push([
      escapeCsv('TOTAL / OVERALL'),
      totalRevenue.toFixed(2),
      totalExpenses.toFixed(2),
      netProfit.toFixed(2),
      escapeCsv(overallMargin)
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(r => r.join(','))
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="financial_summary_export.csv"');
    res.status(200).send(csvContent);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
