import React, { useState, useEffect } from 'react';
import { 
  BarChart, 
  Bar, 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';
import { 
  AlertCircle, 
  TrendingUp, 
  TrendingDown, 
  Home, 
  Wrench, 
  DollarSign, 
  Download, 
  Calendar, 
  PieChart as PieIcon, 
  Activity, 
  RefreshCw 
} from 'lucide-react';
import api, { handleApiError, reportService } from '../services/api';

const Reports = () => {
  const [userRole, setUserRole] = useState('resident');
  
  // Financial Summary State (Admin only)
  const [financialSummary, setFinancialSummary] = useState(null);
  const [financialLoading, setFinancialLoading] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Operational State
  const [occupancyData, setOccupancyData] = useState([]);
  const [maintenanceData, setMaintenanceData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const PIE_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

  useEffect(() => {
    try {
      const userStr = localStorage.getItem('user');
      if (userStr) {
        const u = JSON.parse(userStr);
        setUserRole(u.role || 'resident');
      }
    } catch (e) {}
  }, []);

  // Fetch Financial Summary (Admin only)
  const fetchFinancials = async () => {
    try {
      setFinancialLoading(true);
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await reportService.getFinancialSummary(params);
      setFinancialSummary(res.data);
    } catch (err) {
      if (err.response && err.response.status !== 403) {
        setError(handleApiError(err, 'Failed to fetch financial summary'));
      }
    } finally {
      setFinancialLoading(false);
    }
  };

  // Fetch Operational Reports
  const fetchOperationalReports = async () => {
    try {
      setLoading(true);
      const [occRes, mainRes] = await Promise.all([
        api.get('/reports/occupancy'),
        api.get('/reports/maintenance')
      ]);

      const occ = occRes.data;
      if (occ && (occ.occupied !== undefined || occ.available !== undefined)) {
        setOccupancyData([
          { name: 'Occupied', value: occ.occupied || 0 },
          { name: 'Available', value: occ.available || 0 }
        ]);
      } else {
        setOccupancyData(Array.isArray(occRes.data) ? occRes.data : []);
      }

      const main = mainRes.data;
      if (main && typeof main === 'object' && !Array.isArray(main)) {
        setMaintenanceData(
          Object.entries(main).map(([status, count]) => ({ status, count }))
        );
      } else {
        setMaintenanceData(Array.isArray(mainRes.data) ? mainRes.data : []);
      }
    } catch (err) {
      setError(handleApiError(err, 'Failed to fetch operational report data'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOperationalReports();
    if (userRole === 'admin') {
      fetchFinancials();
    }
  }, [userRole, startDate, endDate]);

  // Export Financial CSV
  const handleExportFinancialCSV = async () => {
    try {
      setExporting(true);
      const params = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const response = await reportService.exportFinancialSummaryCSV(params);
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `financial_summary_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(handleApiError(err, 'Failed to export financial summary CSV.'));
    } finally {
      setExporting(false);
    }
  };

  const resetDateFilter = () => {
    setStartDate('');
    setEndDate('');
  };

  if (loading && financialLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  const monthlyData = financialSummary?.monthlyFinancials || [];
  const categoryData = financialSummary?.categoryBreakdown || [];

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Financial & Operational Analytics</h1>
          <p className="text-sm text-gray-500 mt-1">
            {userRole === 'admin'
              ? 'Comprehensive performance analytics: revenue, expenses, net profit, occupancy, and facility maintenance.'
              : 'Operational analytics overview: room occupancy rates and facility maintenance resolution.'}
          </p>
        </div>

        {userRole === 'admin' && (
          <div className="flex items-center gap-3">
            <button
              onClick={handleExportFinancialCSV}
              disabled={exporting}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 font-semibold rounded-lg hover:bg-gray-50 transition shadow-sm text-sm disabled:opacity-50"
            >
              <Download size={16} />
              <span>{exporting ? 'Exporting...' : 'Export Financial CSV'}</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-md flex items-start gap-3">
          <AlertCircle className="text-red-500 mt-0.5" size={18} />
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {/* ADMIN FINANCIAL SECTION */}
      {userRole === 'admin' && (
        <div className="space-y-6">
          {/* Date Filter Bar */}
          <div className="bg-white p-4 rounded-xl border border-gray-100 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <Calendar size={18} className="text-indigo-600" />
              <span>Financial Reporting Period</span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 font-medium">From:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 font-medium">To:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={resetDateFilter}
                  className="flex items-center gap-1 text-xs text-gray-500 hover:text-indigo-600 px-2 py-1 font-medium underline"
                >
                  <RefreshCw size={12} />
                  <span>Clear Filter</span>
                </button>
              )}
            </div>
          </div>

          {/* Financial KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Revenue</p>
                <h3 className="text-2xl font-bold text-indigo-600 mt-1">
                  ${(financialSummary?.totalRevenue || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </h3>
                <span className="text-xs text-emerald-600 font-medium mt-1 inline-block">Recorded simulated payments</span>
              </div>
              <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center">
                <DollarSign size={24} />
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Expenses</p>
                <h3 className="text-2xl font-bold text-rose-600 mt-1">
                  ${(financialSummary?.totalExpenses || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </h3>
                <span className="text-xs text-gray-400 mt-1 inline-block">
                  {financialSummary?.totalExpenseRecords || 0} recorded items
                </span>
              </div>
              <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-xl flex items-center justify-center">
                <TrendingDown size={24} />
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Net Profit</p>
                <h3 className={`text-2xl font-bold mt-1 ${(financialSummary?.netProfit || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  ${(financialSummary?.netProfit || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </h3>
                <span className="text-xs text-gray-400 mt-1 inline-block">Revenue minus Expenses</span>
              </div>
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${(financialSummary?.netProfit || 0) >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
                <TrendingUp size={24} />
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Profit Margin</p>
                <h3 className="text-2xl font-bold text-gray-900 mt-1">
                  {(financialSummary?.profitMargin || 0).toFixed(1)}%
                </h3>
                <span className="text-xs text-gray-400 mt-1 inline-block">Net margin ratio</span>
              </div>
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center">
                <Activity size={24} />
              </div>
            </div>
          </div>

          {/* Financial Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Chart 1: Monthly Revenue vs Expenses Comparison */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp size={20} className="text-indigo-500" />
                <h2 className="text-lg font-bold text-gray-800">Monthly Revenue vs. Expenses</h2>
              </div>
              <div className="h-72">
                {monthlyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyData} margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip 
                        cursor={{ fill: '#f3f4f6' }} 
                        formatter={(val, name) => [`$${Number(val).toFixed(2)}`, name]} 
                      />
                      <Legend />
                      <Bar dataKey="revenue" name="Revenue ($)" fill="#6366f1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expenses" name="Expenses ($)" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400">
                    <TrendingUp size={40} className="mb-2 opacity-30" />
                    <p>No monthly comparison data available</p>
                    <p className="text-xs mt-1">Recorded simulated payments and expenses will populate this chart</p>
                  </div>
                )}
              </div>
            </div>

            {/* Chart 2: Net Profit Trend */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
              <div className="flex items-center gap-2 mb-4">
                <Activity size={20} className="text-emerald-500" />
                <h2 className="text-lg font-bold text-gray-800">Monthly Net Profit Trend</h2>
              </div>
              <div className="h-72">
                {monthlyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={monthlyData} margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip 
                        formatter={(val) => [`$${Number(val).toFixed(2)}`, 'Net Profit']} 
                      />
                      <Legend />
                      <Line 
                        type="monotone" 
                        dataKey="netProfit" 
                        name="Net Profit ($)" 
                        stroke="#10b981" 
                        strokeWidth={3} 
                        dot={{ r: 5 }} 
                        activeDot={{ r: 7 }} 
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-gray-400">
                    <Activity size={40} className="mb-2 opacity-30" />
                    <p>No net profit trend available yet</p>
                  </div>
                )}
              </div>
            </div>

            {/* Chart 3: Expense Category Breakdown */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 lg:col-span-2">
              <div className="flex items-center gap-2 mb-4">
                <PieIcon size={20} className="text-amber-500" />
                <h2 className="text-lg font-bold text-gray-800">Expense Category Breakdown</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                <div className="h-72">
                  {categoryData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={95}
                          paddingAngle={3}
                          dataKey="amount"
                          nameKey="category"
                          label={({ category, percentage }) => `${category} (${percentage}%)`}
                        >
                          {categoryData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val) => [`$${Number(val).toFixed(2)}`, 'Amount']} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-gray-400">
                      <PieIcon size={40} className="mb-2 opacity-30" />
                      <p>No expense category data recorded</p>
                    </div>
                  )}
                </div>

                {/* Category Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase">
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3">Amount</th>
                        <th className="py-2 px-3">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {categoryData.map((cat, idx) => (
                        <tr key={cat.category} className="hover:bg-gray-50/50">
                          <td className="py-2.5 px-3 flex items-center gap-2">
                            <span 
                              className="w-3 h-3 rounded-full shrink-0" 
                              style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} 
                            />
                            <span className="font-medium text-gray-800">{cat.category}</span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-gray-900">
                            ${cat.amount.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-gray-500 text-xs">
                            {cat.percentage}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OPERATIONAL SECTION (Admin & Staff) */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-gray-900 tracking-tight">Hostel Operational Performance</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Occupancy Chart */}
          <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
            <div className="flex items-center gap-2 mb-4">
              <Home size={20} className="text-emerald-500" />
              <h2 className="text-lg font-bold text-gray-800">Room Occupancy Distribution</h2>
            </div>
            <div className="h-72">
              {occupancyData.length > 0 && (occupancyData[0]?.value > 0 || occupancyData[1]?.value > 0) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={occupancyData}
                      cx="50%"
                      cy="50%"
                      innerRadius={65}
                      outerRadius={95}
                      fill="#8884d8"
                      paddingAngle={4}
                      dataKey="value"
                      nameKey="name"
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {occupancyData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-gray-400">
                  <Home size={40} className="mb-2 opacity-30" />
                  <p>No room occupancy data available</p>
                </div>
              )}
            </div>
          </div>

          {/* Maintenance Chart */}
          <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
            <div className="flex items-center gap-2 mb-4">
              <Wrench size={20} className="text-amber-500" />
              <h2 className="text-lg font-bold text-gray-800">Maintenance Requests by Status</h2>
            </div>
            <div className="h-72">
              {maintenanceData.length > 0 && maintenanceData.some(d => d.count > 0) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={maintenanceData} layout="vertical" margin={{ top: 10, right: 30, left: 20, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 12 }} allowDecimals={false} />
                    <YAxis dataKey="status" type="category" width={110} tick={{ fontSize: 12 }} />
                    <Tooltip cursor={{ fill: '#f3f4f6' }} />
                    <Legend />
                    <Bar dataKey="count" name="Requests" fill="#10b981" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-gray-400">
                  <Wrench size={40} className="mb-2 opacity-30" />
                  <p>No maintenance data recorded</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Reports;
