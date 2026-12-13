import React, { useState, useEffect } from 'react';
import { X, Calendar, DollarSign, Layers, AlertCircle, CheckCircle } from 'lucide-react';
import api, { handleApiError } from '../services/api';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value || 0));

const CreatePaymentPlanModal = ({ isOpen, onClose, onPlanCreated, eligibleBills = [] }) => {
  const [selectedBillId, setSelectedBillId] = useState('');
  const [numberOfInstallments, setNumberOfInstallments] = useState(3);
  const [planName, setPlanName] = useState('');
  const [firstDueDate, setFirstDueDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setError('');
      if (eligibleBills.length > 0) {
        setSelectedBillId(eligibleBills[0]._id);
      }
      // Default first due date to 30 days from now
      const defaultDate = new Date();
      defaultDate.setDate(defaultDate.getDate() + 30);
      setFirstDueDate(defaultDate.toISOString().split('T')[0]);
      setNumberOfInstallments(3);
      setPlanName('');
    }
  }, [isOpen, eligibleBills]);

  const selectedBill = eligibleBills.find(b => b._id === selectedBillId);
  const totalAmount = selectedBill ? (selectedBill.totalAmount || 0) : 0;

  // Real-time calculation of installments handling rounding
  const n = parseInt(numberOfInstallments, 10) || 2;
  const baseAmount = totalAmount > 0 ? Math.floor((totalAmount / n) * 100) / 100 : 0;
  const remainder = totalAmount > 0 ? Math.round((totalAmount - (baseAmount * (n - 1))) * 100) / 100 : 0;

  const installmentPreview = [];
  const start = firstDueDate ? new Date(firstDueDate) : new Date();
  for (let i = 1; i <= n; i++) {
    const instDate = new Date(start);
    instDate.setDate(instDate.getDate() + (i - 1) * 30);
    installmentPreview.push({
      num: i,
      amount: i === n ? remainder : baseAmount,
      date: isNaN(instDate.getTime()) ? 'Invalid Date' : instDate.toLocaleDateString()
    });
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBillId) {
      setError('Please select an eligible bill');
      return;
    }

    try {
      setLoading(true);
      setError('');
      await api.post('/payment-plans', {
        billId: selectedBillId,
        numberOfInstallments: n,
        planName: planName.trim() || undefined,
        firstDueDate: firstDueDate || undefined
      });
      onPlanCreated();
      onClose();
    } catch (err) {
      setError(handleApiError(err, 'Failed to create payment plan'));
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex justify-center items-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center p-6 border-b border-gray-100">
          <div>
            <h2 className="text-xl font-bold text-gray-800">Create Payment Plan</h2>
            <p className="text-xs text-gray-500 mt-1">Split an outstanding bill into structured installments</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded-md flex items-start gap-2 text-sm text-red-700">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Select Bill */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
              Select Unpaid Bill
            </label>
            {eligibleBills.length === 0 ? (
              <p className="text-sm text-amber-600 bg-amber-50 p-3 rounded-xl border border-amber-200">
                No eligible unpaid bills found without an active payment plan.
              </p>
            ) : (
              <select
                value={selectedBillId}
                onChange={(e) => setSelectedBillId(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-gray-50/50"
              >
                {eligibleBills.map((b) => (
                  <option key={b._id} value={b._id}>
                    Invoice #{b._id.substring(0, 8)} — {b.resident?.userId?.name || b.resident?.registerNumber || 'Resident'} ({money(b.totalAmount)})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Plan Name */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
              Plan Title (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. 3-Month Semester Installment Plan"
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-gray-50/50"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Number of installments */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                Number of Installments
              </label>
              <select
                value={numberOfInstallments}
                onChange={(e) => setNumberOfInstallments(Number(e.target.value))}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-gray-50/50"
              >
                <option value={2}>2 Installments</option>
                <option value={3}>3 Installments</option>
                <option value={4}>4 Installments</option>
                <option value={6}>6 Installments</option>
                <option value={12}>12 Installments</option>
              </select>
            </div>

            {/* First Due Date */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                First Due Date
              </label>
              <input
                type="date"
                value={firstDueDate}
                onChange={(e) => setFirstDueDate(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-gray-50/50"
              />
            </div>
          </div>

          {/* Installment Schedule Preview */}
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
            <div className="flex justify-between items-center text-xs font-semibold text-gray-600 uppercase tracking-wider">
              <span>Installment Schedule Preview</span>
              <span className="text-indigo-600 font-bold">Total: {money(totalAmount)}</span>
            </div>

            <div className="space-y-2">
              {installmentPreview.map((inst) => (
                <div key={inst.num} className="flex justify-between items-center bg-white px-3 py-2 rounded-lg border border-gray-100 text-xs">
                  <span className="font-semibold text-gray-700">Installment #{inst.num}</span>
                  <span className="text-gray-500 flex items-center gap-1">
                    <Calendar size={12} /> {inst.date}
                  </span>
                  <span className="font-bold text-indigo-600">{money(inst.amount)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || eligibleBills.length === 0}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? 'Creating Plan...' : 'Create Payment Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreatePaymentPlanModal;

