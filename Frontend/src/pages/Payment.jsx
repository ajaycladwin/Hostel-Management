import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CreditCard, ShieldCheck } from 'lucide-react';
import api, { handleApiError } from '../services/api';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(value || 0));

export default function Payment() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [bill, setBill] = useState(null);
  const [history, setHistory] = useState([]);
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    const [billRes, historyRes] = await Promise.all([api.get(`/bills/${id}`), api.get('/bills/payments/history')]);
    setBill(billRes.data);
    setHistory((historyRes.data || []).filter(p => p.bill?._id === id && ['Recorded', 'Success'].includes(p.status)));
  };
  useEffect(() => { load().catch(err => setError(handleApiError(err, 'Unable to load this bill.'))); }, [id]);

  const paid = useMemo(() => history.reduce((sum, payment) => sum + Number(payment.amount || 0), 0), [history]);
  const outstanding = Math.max(0, Number(bill?.totalAmount || 0) - paid);
  const resident = bill?.resident;
  const residentName = resident?.userId?.name || resident?.registerNumber || 'Resident';

  const submit = async event => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const key = window.crypto?.randomUUID?.();
      if (!key) throw new Error('This browser cannot create a secure payment request. Update the browser and retry.');
      const response = await api.post(`/bills/${id}/payments`, { amount: Number(amount), paymentMethod, idempotencyKey: key });
      navigate(`/payment/${id}/receipt/${response.data.payment._id}`);
    } catch (err) {
      setError(err.response ? handleApiError(err, 'Unable to record payment.') : err.message);
      setBusy(false);
    }
  };

  if (error && !bill) return <div className="mx-auto max-w-2xl p-8 text-center text-red-700" role="alert">{error}<div><Link to="/billing" className="text-indigo-700">Return to billing</Link></div></div>;
  if (!bill) return <div className="p-8 text-center">Loading bill…</div>;

  return <main className="mx-auto max-w-2xl space-y-5 py-6">
    <Link to="/billing" className="inline-flex items-center gap-2 text-sm text-indigo-700"><ArrowLeft size={16}/> Back to billing</Link>
    <section className="rounded-3xl border bg-white p-6 shadow-sm sm:p-8">
      <div className="flex items-start gap-3"><div className="rounded-xl bg-indigo-50 p-3 text-indigo-700"><CreditCard/></div><div><h1 className="text-2xl font-bold text-gray-900">Pay bill</h1><p className="mt-1 text-sm text-gray-500">Academic payment simulation</p></div></div>
      <dl className="mt-6 grid gap-4 rounded-2xl bg-gray-50 p-5 sm:grid-cols-2">
        <div><dt className="text-xs text-gray-500">Resident</dt><dd className="font-semibold">{residentName}</dd></div>
        <div><dt className="text-xs text-gray-500">Resident ID</dt><dd className="font-semibold">{resident?.registerNumber || resident?._id}</dd></div>
        <div><dt className="text-xs text-gray-500">Bill number</dt><dd className="font-semibold">BILL-{id.slice(-8).toUpperCase()}</dd></div>
        <div><dt className="text-xs text-gray-500">Original bill amount</dt><dd className="font-semibold">{money(bill.totalAmount)}</dd></div>
        <div><dt className="text-xs text-gray-500">Previously paid</dt><dd className="font-semibold">{money(paid)}</dd></div>
        <div><dt className="text-xs text-gray-500">Outstanding balance</dt><dd className="font-bold text-indigo-700">{money(outstanding)}</dd></div>
      </dl>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {outstanding > 0 ? <form onSubmit={submit} className="mt-6 space-y-5">
        <label className="block text-sm font-semibold text-gray-700">Payment amount
          <div className="mt-1 flex items-center rounded-xl border px-3"><span className="text-gray-400">₹</span><input required type="number" min="0.01" max={(outstanding).toFixed(2)} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="w-full border-0 px-2 py-3 outline-none focus:ring-0" placeholder="Enter an amount up to the balance"/></div>
        </label>
        <fieldset><legend className="mb-2 text-sm font-semibold text-gray-700">Payment method</legend><div className="grid grid-cols-3 gap-2">{['UPI', 'Card', 'Net Banking'].map(method => <label key={method} className={`cursor-pointer rounded-xl border p-3 text-center text-sm font-medium ${paymentMethod === method ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'text-gray-600'}`}><input className="sr-only" type="radio" name="paymentMethod" value={method} checked={paymentMethod === method} onChange={() => setPaymentMethod(method)}/>{method}</label>)}</div></fieldset>
        <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 py-3 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"><ShieldCheck size={18}/>{busy ? 'Recording payment…' : 'Pay Now'}</button>
      </form> : <p className="mt-6 rounded-xl bg-green-50 p-4 font-medium text-green-800">This bill is fully paid.</p>}
    </section>
  </main>;
}
