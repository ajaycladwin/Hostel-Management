import React, { useState } from 'react';
import { X, Calendar, CheckCircle2, Clock, AlertCircle, CreditCard, Ban } from 'lucide-react';
import api, { handleApiError } from '../services/api';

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

const PaymentPlanScheduleModal = ({ isOpen, onClose, plan, userRole, onUpdate }) => {
  const [payingInstNum, setPayingInstNum] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen || !plan) return null;

  const progressPercent = plan.totalAmount > 0 
    ? Math.min(100, Math.round(((plan.amountPaid || 0) / plan.totalAmount) * 100)) 
    : 0;

  const handlePayInstallment = async (installment) => {
    try {
      setError('');
      setSuccessMsg('');
      setPayingInstNum(installment.installmentNumber);

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        setError('Razorpay SDK failed to load. Please check your network connection.');
        setPayingInstNum(null);
        return;
      }

      // Step 1: Create Order on Backend
      const orderRes = await api.post(`/payment-plans/${plan._id}/installments/${installment.installmentNumber}/create-order`);
      const { order, key_id } = orderRes.data;

      // Step 2: Open Razorpay Checkout Modal
      const options = {
        key: key_id,
        amount: order.amount,
        currency: order.currency,
        name: 'Hostel Management System',
        description: `Installment #${installment.installmentNumber} for ${plan.planName}`,
        order_id: order.id,
        handler: async function (response) {
          try {
            // Step 3: Cryptographically verify on Backend
            await api.post(`/payment-plans/${plan._id}/installments/${installment.installmentNumber}/verify-payment`, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
            setSuccessMsg(`Installment #${installment.installmentNumber} paid successfully!`);
            if (onUpdate) onUpdate();
          } catch (verErr) {
            setError(handleApiError(verErr, 'Payment verification failed'));
          } finally {
            setPayingInstNum(null);
          }
        },
        modal: {
          ondismiss: () => setPayingInstNum(null)
        },
        prefill: {
          name: plan.resident?.userId?.name || 'Resident',
          email: plan.resident?.userId?.email || 'resident@example.com',
        },
        theme: {
          color: '#4f46e5'
        }
      };

      const paymentObject = new window.Razorpay(options);
      paymentObject.open();
    } catch (err) {
      setError(handleApiError(err, 'Failed to initiate installment payment'));
      setPayingInstNum(null);
    }
  };

  const handleCancelPlan = async () => {
    if (!window.confirm('Are you sure you want to cancel this payment plan?')) return;
    try {
      setCancelling(true);
      setError('');
      await api.patch(`/payment-plans/${plan._id}/cancel`);
      setSuccessMsg('Payment plan cancelled successfully');
      if (onUpdate) onUpdate();
    } catch (err) {
      setError(handleApiError(err, 'Failed to cancel plan'));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex justify-center items-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex justify-between items-start p-6 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-gray-900">{plan.planName || 'Installment Plan'}</h2>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                plan.status === 'Completed' 
                  ? 'bg-green-100 text-green-700' 
                  : plan.status === 'Cancelled'
                  ? 'bg-red-100 text-red-700'
                  : 'bg-indigo-100 text-indigo-700'
              }`}>
                {plan.status}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Resident: <span className="font-medium text-gray-700">{plan.resident?.userId?.name || plan.resident?.registerNumber || 'Resident'}</span> • Bill #{plan.bill?._id ? plan.bill._id.substring(0, 8) : 'N/A'}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {error && (
            <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded-md flex items-start gap-2 text-sm text-red-700">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="bg-green-50 border-l-4 border-green-500 p-3 rounded-md flex items-start gap-2 text-sm text-green-700">
              <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Balance Cards & Progress */}
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-xs text-gray-500 font-medium">Total Plan</p>
                <p className="text-lg font-bold text-gray-900 mt-0.5">${plan.totalAmount}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 font-medium">Paid So Far</p>
                <p className="text-lg font-bold text-green-600 mt-0.5">${plan.amountPaid || 0}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 font-medium">Remaining Balance</p>
                <p className="text-lg font-bold text-indigo-600 mt-0.5">${plan.remainingBalance}</p>
              </div>
            </div>

            {/* Progress bar */}
            <div>
              <div className="flex justify-between text-xs text-gray-600 mb-1">
                <span>Payment Progress</span>
                <span className="font-semibold">{progressPercent}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                <div
                  className="bg-indigo-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                ></div>
              </div>
            </div>
          </div>

          {/* Installments Table */}
          <div>
            <h3 className="text-sm font-bold text-gray-800 mb-3 uppercase tracking-wider">
              Installment Schedule
            </h3>
            <div className="border border-gray-100 rounded-xl overflow-hidden shadow-sm">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 border-b border-gray-100">
                  <tr>
                    <th className="p-3 font-semibold">#</th>
                    <th className="p-3 font-semibold">Amount</th>
                    <th className="p-3 font-semibold">Due Date</th>
                    <th className="p-3 font-semibold">Status</th>
                    <th className="p-3 font-semibold">Paid Date</th>
                    {userRole === 'resident' && <th className="p-3 font-semibold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {(plan.installments || []).map((inst) => {
                    const isPaid = inst.status === 'Paid';
                    return (
                      <tr key={inst.installmentNumber} className="hover:bg-gray-50/50">
                        <td className="p-3 font-bold text-gray-800">#{inst.installmentNumber}</td>
                        <td className="p-3 font-bold text-gray-900">${inst.amount}</td>
                        <td className="p-3 text-gray-600 flex items-center gap-1 mt-1">
                          <Calendar size={13} className="text-gray-400" />
                          {new Date(inst.dueDate).toLocaleDateString()}
                        </td>
                        <td className="p-3">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            isPaid
                              ? 'bg-green-100 text-green-700'
                              : inst.status === 'Overdue'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}>
                            {inst.status}
                          </span>
                        </td>
                        <td className="p-3 text-gray-500">
                          {inst.paidAt ? new Date(inst.paidAt).toLocaleDateString() : '—'}
                        </td>
                        {userRole === 'resident' && (
                          <td className="p-3 text-right">
                            {!isPaid && plan.status === 'Active' && (
                              <button
                                onClick={() => handlePayInstallment(inst)}
                                disabled={payingInstNum === inst.installmentNumber}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 rounded-lg font-medium text-xs flex items-center gap-1 ml-auto shadow-sm transition-colors disabled:opacity-50"
                              >
                                <CreditCard size={12} />
                                {payingInstNum === inst.installmentNumber ? 'Processing...' : 'Pay'}
                              </button>
                            )}
                            {isPaid && (
                              <span className="text-green-600 font-medium inline-flex items-center gap-1">
                                <CheckCircle2 size={13} /> Paid
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-between items-center p-4 bg-gray-50 border-t border-gray-100 rounded-b-2xl">
          {userRole === 'admin' && plan.status === 'Active' ? (
            <button
              onClick={handleCancelPlan}
              disabled={cancelling}
              className="text-xs text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-1.5 rounded-lg border border-red-200 font-medium flex items-center gap-1 transition-colors disabled:opacity-50"
            >
              <Ban size={14} />
              {cancelling ? 'Cancelling...' : 'Cancel Payment Plan'}
            </button>
          ) : <div></div>}
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-200 rounded-xl hover:bg-gray-100 transition-colors shadow-sm"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};

export default PaymentPlanScheduleModal;

