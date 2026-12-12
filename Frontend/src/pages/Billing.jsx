import React, { useState, useEffect } from 'react';
import { FileText, CheckCircle, AlertCircle, Eye, CreditCard, Search, Filter, Layers, PlusCircle, Calendar, ArrowRight } from 'lucide-react';
import api, { handleApiError } from '../services/api';
import CreateBillModal from '../components/CreateBillModal';
import InvoiceModal from '../components/InvoiceModal';
import CreatePaymentPlanModal from '../components/CreatePaymentPlanModal';
import PaymentPlanScheduleModal from '../components/PaymentPlanScheduleModal';

const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

const Billing = () => {
  const [activeTab, setActiveTab] = useState('invoices'); // 'invoices' | 'payment-plans'
  const [bills, setBills] = useState([]);
  const [paymentPlans, setPaymentPlans] = useState([]);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [plansLoading, setPlansLoading] = useState(false);
  const [error, setError] = useState('');

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCreatePlanModalOpen, setIsCreatePlanModalOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);
  
  // Filtering & Stats for Invoices
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');

  // Filtering for Plans
  const [planFilterStatus, setPlanFilterStatus] = useState('All');
  const [planSearchTerm, setPlanSearchTerm] = useState('');

  // Current user role
  const userStr = localStorage.getItem('user');
  const userRole = userStr ? (JSON.parse(userStr).role || 'resident') : 'resident';

  const fetchBills = async () => {
    try {
      setLoading(true);
      const response = await api.get('/bills');
      setBills(response.data);
    } catch (err) {
      setError(handleApiError(err, 'Failed to fetch bills'));
    } finally {
      setLoading(false);
    }
  };

  const fetchPaymentPlans = async () => {
    try {
      setPlansLoading(true);
      const response = await api.get('/payment-plans');
      setPaymentPlans(response.data);
      // If modal was open for a specific plan, refresh it
      if (selectedPlan) {
        const updated = response.data.find(p => p._id === selectedPlan._id);
        if (updated) setSelectedPlan(updated);
      }
    } catch (err) {
      console.error('Failed to fetch payment plans:', err);
    } finally {
      setPlansLoading(false);
    }
  };

  const fetchPaymentHistory = async () => {
    try {
      const response = await api.get('/bills/payments/history');
      setPaymentHistory(response.data || []);
    } catch (err) {
      console.error('Failed to fetch payment history:', err);
    }
  };

  useEffect(() => {
    fetchBills();
    fetchPaymentPlans();
    fetchPaymentHistory();
  }, []);

  const handlePayRazorpay = async (bill) => {
    try {
      setError('');
      const res = await loadRazorpayScript();
      if (!res) {
        setError('Razorpay SDK failed to load. Are you online?');
        return;
      }

      const orderRes = await api.post(`/bills/${bill._id}/create-order`);
      const { order, key_id } = orderRes.data;

      const options = {
        key: key_id,
        amount: order.amount,
        currency: order.currency,
        name: 'Hostel Management System',
        description: `Payment for Bill #${bill._id}`,
        order_id: order.id,
        handler: async function (response) {
          try {
            await api.post(`/bills/${bill._id}/verify-payment`, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
            fetchBills();
            fetchPaymentPlans();
            fetchPaymentHistory();
            alert('Payment Successful!');
          } catch (err) {
            alert(handleApiError(err, 'Payment Verification Failed'));
          }
        },
        prefill: {
          name: bill.resident?.name || 'Resident',
          email: bill.resident?.email || 'resident@example.com',
        },
        theme: {
          color: '#4f46e5'
        }
      };

      const paymentObject = new window.Razorpay(options);
      paymentObject.open();
    } catch (err) {
      setError(handleApiError(err, 'Failed to initiate payment. Check configuration.'));
    }
  };

  // Bills stats
  const totalBills = bills.length;
  const paidBills = bills.filter(b => b.paymentStatus === 'Paid').length;
  const unpaidBills = bills.filter(b => b.paymentStatus === 'Unpaid' || b.paymentStatus === 'Partially Paid').length;
  const overdueBills = bills.filter(b => b.paymentStatus === 'Overdue').length;
  const totalRevenue = bills.filter(b => b.paymentStatus === 'Paid').reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);
  const pendingAmount = bills.filter(b => b.paymentStatus !== 'Paid').reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);

  const filteredBills = bills.filter(b => {
    const matchesStatus = filterStatus === 'All' || b.paymentStatus === filterStatus;
    const residentName = b.resident?.userId?.name || b.resident?.registerNumber || '';
    const matchesSearch = residentName.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          b._id.includes(searchTerm);
    return matchesStatus && matchesSearch;
  });

  // Plans stats
  const totalPlansCount = paymentPlans.length;
  const activePlansCount = paymentPlans.filter(p => p.status === 'Active').length;
  const completedPlansCount = paymentPlans.filter(p => p.status === 'Completed').length;
  const totalPlanBalanceRemaining = paymentPlans.filter(p => p.status === 'Active').reduce((acc, curr) => acc + (curr.remainingBalance || 0), 0);

  const filteredPlans = paymentPlans.filter(p => {
    const matchesStatus = planFilterStatus === 'All' || p.status === planFilterStatus;
    const residentName = p.resident?.userId?.name || p.resident?.registerNumber || '';
    const planName = p.planName || '';
    const matchesSearch = residentName.toLowerCase().includes(planSearchTerm.toLowerCase()) ||
                          planName.toLowerCase().includes(planSearchTerm.toLowerCase()) ||
                          p._id.includes(planSearchTerm);
    return matchesStatus && matchesSearch;
  });

  // Eligible bills for new payment plan (unpaid/partially paid without an active plan)
  const eligibleBillsForPlan = bills.filter(b => {
    if (b.paymentStatus === 'Paid') return false;
    const hasActivePlan = paymentPlans.some(p => p.bill?._id === b._id && p.status === 'Active');
    return !hasActivePlan;
  });

  if (loading && bills.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      
      {/* Top Header & Tab Switcher */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Billing & Payments</h1>
          <p className="text-sm text-gray-500 mt-1">Manage invoices, track installments, and process secure payments</p>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'invoices' && (userRole === 'admin' || userRole === 'staff') && (
            <button 
              onClick={() => setIsCreateModalOpen(true)}
              className="bg-indigo-600 text-white px-4 py-2.5 rounded-xl flex items-center gap-2 hover:bg-indigo-700 transition-colors shadow-sm text-sm font-semibold"
            >
              <FileText size={16} />
              Generate Bill
            </button>
          )}

          {activeTab === 'payment-plans' && userRole === 'admin' && (
            <button 
              onClick={() => setIsCreatePlanModalOpen(true)}
              className="bg-indigo-600 text-white px-4 py-2.5 rounded-xl flex items-center gap-2 hover:bg-indigo-700 transition-colors shadow-sm text-sm font-semibold"
            >
              <PlusCircle size={16} />
              Create Payment Plan
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-xl flex items-start gap-3">
          <AlertCircle className="text-red-500 mt-0.5" size={18} />
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200">
        <button
          onClick={() => setActiveTab('invoices')}
          className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'invoices'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <FileText size={16} />
          Invoices & Bills
          <span className="bg-gray-100 text-gray-700 text-xs px-2 py-0.5 rounded-full font-bold">
            {totalBills}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('payment-plans')}
          className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'payment-plans'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <Layers size={16} />
          Payment Plans & Installments
          <span className="bg-indigo-50 text-indigo-700 text-xs px-2 py-0.5 rounded-full font-bold">
            {totalPlansCount}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('payment-history')}
          className={`pb-3 px-4 text-sm font-semibold flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === 'payment-history'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <CreditCard size={16} />
          Payment History
          <span className="bg-emerald-50 text-emerald-700 text-xs px-2 py-0.5 rounded-full font-bold">
            {paymentHistory.length}
          </span>
        </button>
      </div>

      {/* TAB 1: INVOICES */}
      {activeTab === 'invoices' && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Total Bills</p>
              <p className="text-2xl font-bold text-gray-800 mt-1">{totalBills}</p>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Paid</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{paidBills}</p>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Unpaid / Partial</p>
              <p className="text-2xl font-bold text-amber-500 mt-1">{unpaidBills}</p>
            </div>
            {(userRole === 'admin' || userRole === 'staff') && (
              <>
                <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                  <p className="text-xs text-gray-500 font-medium uppercase">Total Revenue</p>
                  <p className="text-2xl font-bold text-indigo-600 mt-1">${totalRevenue}</p>
                </div>
                <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
                  <p className="text-xs text-gray-500 font-medium uppercase">Pending Amount</p>
                  <p className="text-2xl font-bold text-red-500 mt-1">${pendingAmount}</p>
                </div>
              </>
            )}
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl shadow-sm border border-gray-100">
            <div className="relative w-full md:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
              <input 
                type="text" 
                placeholder="Search by resident name or ID..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex items-center gap-2 w-full md:w-auto">
              <Filter size={18} className="text-gray-400" />
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="border border-gray-200 rounded-lg text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              >
                <option value="All">All Status</option>
                <option value="Paid">Paid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Unpaid">Unpaid</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider border-b border-gray-100">
                    <th className="p-4 font-semibold">Invoice ID</th>
                    <th className="p-4 font-semibold">Resident</th>
                    <th className="p-4 font-semibold">Room</th>
                    <th className="p-4 font-semibold">Total</th>
                    <th className="p-4 font-semibold">Due Date</th>
                    <th className="p-4 font-semibold">Status</th>
                    <th className="p-4 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredBills.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="p-8 text-center text-gray-500 text-sm">No bills found matching your criteria.</td>
                    </tr>
                  ) : (
                    filteredBills.map(bill => (
                      <tr key={bill._id} className="hover:bg-gray-50/50 transition-colors text-sm">
                        <td className="p-4 text-xs font-mono text-gray-500">{bill._id.substring(0, 8)}...</td>
                        <td className="p-4 font-medium text-gray-900">{bill.resident?.userId?.name || bill.resident?.registerNumber || 'N/A'}</td>
                        <td className="p-4 text-gray-600 text-sm">{bill.room?.roomNumber || bill.resident?.room?.roomNumber || 'N/A'}</td>
                        <td className="p-4 font-bold text-indigo-600">${bill.totalAmount}</td>
                        <td className="p-4 text-sm text-gray-600">{new Date(bill.dueDate).toLocaleDateString()}</td>
                        <td className="p-4">
                          {bill.paymentStatus === 'Paid' ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-700">Paid</span>
                          ) : bill.paymentStatus === 'Partially Paid' ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">Partially Paid</span>
                          ) : bill.paymentStatus === 'Overdue' ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">Overdue</span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">Unpaid</span>
                          )}
                        </td>
                        <td className="p-4 flex items-center gap-2">
                          <button 
                            onClick={() => setSelectedInvoice(bill)}
                            className="text-xs font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-sm"
                            title="View Invoice"
                          >
                            <Eye size={14} /> View
                          </button>
                          
                          {bill.paymentStatus !== 'Paid' && userRole === 'resident' && (
                            <button 
                              onClick={() => handlePayRazorpay(bill)}
                              className="text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-sm font-semibold"
                            >
                              <CreditCard size={14} /> Pay Full
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PAYMENT PLANS & INSTALLMENT TRACKING */}
      {activeTab === 'payment-plans' && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Total Payment Plans</p>
              <p className="text-2xl font-bold text-gray-800 mt-1">{totalPlansCount}</p>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Active Plans</p>
              <p className="text-2xl font-bold text-indigo-600 mt-1">{activePlansCount}</p>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Completed Plans</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{completedPlansCount}</p>
            </div>
            <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 font-medium uppercase">Remaining Balance</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">${totalPlanBalanceRemaining}</p>
            </div>
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white p-4 rounded-xl shadow-sm border border-gray-100">
            <div className="relative w-full md:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
              <input 
                type="text" 
                placeholder="Search plan, resident..."
                value={planSearchTerm}
                onChange={(e) => setPlanSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex items-center gap-2 w-full md:w-auto">
              <Filter size={18} className="text-gray-400" />
              <select 
                value={planFilterStatus}
                onChange={(e) => setPlanFilterStatus(e.target.value)}
                className="border border-gray-200 rounded-lg text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              >
                <option value="All">All Plans</option>
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {/* Payment Plans Table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider border-b border-gray-100">
                    <th className="p-4 font-semibold">Plan Details</th>
                    <th className="p-4 font-semibold">Resident</th>
                    <th className="p-4 font-semibold">Total Amount</th>
                    <th className="p-4 font-semibold">Paid</th>
                    <th className="p-4 font-semibold">Balance</th>
                    <th className="p-4 font-semibold">Progress</th>
                    <th className="p-4 font-semibold">Status</th>
                    <th className="p-4 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="p-8 text-center text-gray-500 text-sm">
                        {plansLoading ? 'Loading payment plans...' : 'No payment plans found.'}
                      </td>
                    </tr>
                  ) : (
                    filteredPlans.map((plan) => {
                      const percent = plan.totalAmount > 0 
                        ? Math.min(100, Math.round(((plan.amountPaid || 0) / plan.totalAmount) * 100)) 
                        : 0;
                      return (
                        <tr key={plan._id} className="hover:bg-gray-50/50 transition-colors text-sm">
                          <td className="p-4">
                            <p className="font-semibold text-gray-900">{plan.planName}</p>
                            <p className="text-xs text-gray-500 mt-0.5">
                              {plan.numberOfInstallments} Installments • Bill #{plan.bill?._id ? plan.bill._id.substring(0, 8) : 'N/A'}
                            </p>
                          </td>
                          <td className="p-4">
                            <p className="font-medium text-gray-900">
                              {plan.resident?.userId?.name || plan.resident?.registerNumber || 'Resident'}
                            </p>
                            <p className="text-xs text-gray-500">
                              {plan.resident?.department ? `${plan.resident.department} - Yr ${plan.resident.year}` : ''}
                            </p>
                          </td>
                          <td className="p-4 font-bold text-gray-900">${plan.totalAmount}</td>
                          <td className="p-4 font-bold text-green-600">${plan.amountPaid || 0}</td>
                          <td className="p-4 font-bold text-amber-600">${plan.remainingBalance}</td>
                          <td className="p-4 w-36">
                            <div className="flex justify-between text-xs text-gray-600 mb-1">
                              <span>{percent}%</span>
                            </div>
                            <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                              <div
                                className="bg-indigo-600 h-2 rounded-full"
                                style={{ width: `${percent}%` }}
                              ></div>
                            </div>
                          </td>
                          <td className="p-4">
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${
                              plan.status === 'Completed'
                                ? 'bg-green-100 text-green-700'
                                : plan.status === 'Cancelled'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-indigo-100 text-indigo-700'
                            }`}>
                              {plan.status}
                            </span>
                          </td>
                          <td className="p-4">
                            <button
                              onClick={() => setSelectedPlan(plan)}
                              className="text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-sm"
                            >
                              <Calendar size={14} /> Schedule & Pay
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODALS */}
      <CreateBillModal 
        isOpen={isCreateModalOpen} 
        onClose={() => setIsCreateModalOpen(false)} 
        onBillCreated={fetchBills} 
      />

      <InvoiceModal 
        isOpen={!!selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
        bill={selectedInvoice}
      />

      <CreatePaymentPlanModal
        isOpen={isCreatePlanModalOpen}
        onClose={() => setIsCreatePlanModalOpen(false)}
        onPlanCreated={() => {
          fetchPaymentPlans();
          fetchBills();
        }}
        eligibleBills={eligibleBillsForPlan}
      />

      <PaymentPlanScheduleModal
        isOpen={!!selectedPlan}
        onClose={() => setSelectedPlan(null)}
        plan={selectedPlan}
        userRole={userRole}
        onUpdate={() => {
          fetchPaymentPlans();
          fetchBills();
          fetchPaymentHistory();
        }}
      />

      {/* TAB 3: PAYMENT HISTORY */}
      {activeTab === 'payment-history' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider border-b border-gray-100">
                  <th className="p-4 font-semibold">Date</th>
                  <th className="p-4 font-semibold">Resident</th>
                  <th className="p-4 font-semibold">Bill ID</th>
                  <th className="p-4 font-semibold">Gateway</th>
                  <th className="p-4 font-semibold">Transaction Ref</th>
                  <th className="p-4 font-semibold">Amount</th>
                  <th className="p-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {paymentHistory.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="p-8 text-center text-gray-500">No payment transactions recorded yet.</td>
                  </tr>
                ) : (
                  paymentHistory.map((p) => (
                    <tr key={p._id} className="hover:bg-gray-50/50">
                      <td className="p-4 text-gray-600">
                        {new Date(p.paidAt || p.createdAt).toLocaleString()}
                      </td>
                      <td className="p-4 font-medium text-gray-900">
                        {p.resident?.userId?.name || p.resident?.registerNumber || 'N/A'}
                      </td>
                      <td className="p-4 font-mono text-xs text-gray-500">
                        {p.bill?._id ? p.bill._id.substring(0, 8) + '...' : 'N/A'}
                      </td>
                      <td className="p-4 text-gray-700">{p.gateway}</td>
                      <td className="p-4 font-mono text-xs text-gray-500">
                        {p.gatewayPaymentId || 'Offline'}
                      </td>
                      <td className="p-4 font-bold text-indigo-600">${p.amount}</td>
                      <td className="p-4">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          p.status === 'Success'
                            ? 'bg-green-100 text-green-700'
                            : p.status === 'Failed'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}>
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  );
};

export default Billing;
