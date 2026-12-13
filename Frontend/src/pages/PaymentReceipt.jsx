import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Printer } from 'lucide-react';
import api, { handleApiError } from '../services/api';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value || 0));

export default function PaymentReceipt() {
  const { id, paymentId } = useParams();
  const [bill, setBill] = useState(null);
  const [payment, setPayment] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.get(`/bills/${id}`), api.get('/bills/payments/history')])
      .then(([billRes, historyRes]) => {
        const rows = (historyRes.data || []).filter(row => row.bill?._id === id && ['Recorded', 'Success'].includes(row.status));
        const currentPayment = rows.find(row => row._id === paymentId);
        if (!currentPayment) throw new Error('Payment receipt was not found for this account.');
        const sumPaid = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        setBill(billRes.data);
        setPayment(currentPayment);
        setRemaining(Math.max(0, Number(billRes.data.totalAmount || 0) - sumPaid));
      })
      .catch(err => setError(err.response
        ? handleApiError(err, 'Unable to load the receipt.')
        : err.message || 'Unable to load the receipt.'));
  }, [id, paymentId]);

  if (error) return <div className="mx-auto max-w-2xl py-10 text-center"><p role="alert" className="text-red-700">{error}</p><Link to="/billing" className="mt-4 inline-block text-indigo-700">Return to billing</Link></div>;
  if (!bill || !payment) return <div className="p-8 text-center">Loading verified receipt…</div>;

  const resident = bill.resident;
  const name = resident?.userId?.name || resident?.registerNumber || 'Resident';
  const status = remaining === 0 ? 'PAID' : 'PARTIALLY PAID';
  return <div className="mx-auto max-w-3xl space-y-5 py-6">
    <Link to="/billing" className="inline-flex items-center gap-2 text-sm text-indigo-700 print:hidden"><ArrowLeft size={16}/> Return to billing</Link>
    <article className="rounded-3xl border bg-white p-6 shadow-sm sm:p-10">
      <div className="text-center">
        <CheckCircle2 className="mx-auto text-green-600" size={48}/>
        <p className="mt-3 text-xs font-bold tracking-[0.2em] text-indigo-700">HOSTELPRO MANAGEMENT</p>
        <h1 className="mt-2 text-2xl font-bold">Payment receipt</h1>
        <p className="mt-2 text-sm text-green-700">Payment record created for the academic simulation.</p>
      </div>
      <dl className="mt-8 divide-y border-y">
        {[
          ['Resident', name], ['Resident ID', resident?.registerNumber || resident?._id],
          ['Bill number', `BILL-${id.slice(-8).toUpperCase()}`], ['Transaction reference', payment.transactionReference || 'Legacy record'],
          ['Amount paid', money(payment.amount)], ['Payment method', payment.paymentMethod || 'Legacy record'], ['Payment date', new Date(payment.paidAt || payment.createdAt).toLocaleString()],
          ['Remaining balance', money(remaining)], ['Payment status', status]
        ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-4 text-sm"><dt className="text-gray-500">{label}</dt><dd className="text-right font-semibold">{value}</dd></div>)}
      </dl>
      <button onClick={() => window.print()} className="mx-auto mt-7 flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-3 font-semibold text-white print:hidden"><Printer size={17}/> Print receipt</button>
    </article>
  </div>;
}
