import React, { useCallback, useEffect, useState } from 'react';
import { Bell, RefreshCw } from 'lucide-react';
import { notificationService } from '../services/api';

const statusStyles = {
  sent: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800',
  unconfigured: 'bg-amber-100 text-amber-800',
  test_mode: 'bg-blue-100 text-blue-800',
  pending: 'bg-gray-100 text-gray-700'
};

export default function Notifications() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await notificationService.getAdminHistory({ limit: 100 });
      setHistory(response.data.history || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load notification history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-indigo-700"><Bell size={20} /><span className="text-sm font-semibold uppercase tracking-wide">Administration</span></div>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Notifications</h1>
          <p className="mt-1 text-sm text-gray-500">Email and SMS delivery history. Recipient details are masked for privacy.</p>
        </div>
        <button onClick={loadHistory} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </header>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
              <tr><th className="px-5 py-3">Type</th><th className="px-5 py-3">Recipient</th><th className="px-5 py-3">Subject / message</th><th className="px-5 py-3">Date</th><th className="px-5 py-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? <tr><td className="px-5 py-8 text-center text-gray-500" colSpan="5">Loading notification history…</td></tr>
                : history.length === 0 ? <tr><td className="px-5 py-10 text-center text-gray-500" colSpan="5">No email or SMS delivery history yet.</td></tr>
                  : history.map(item => <tr key={item.id} className="align-top hover:bg-gray-50">
                    <td className="whitespace-nowrap px-5 py-4"><span className="font-semibold text-gray-800">{item.type}</span></td>
                    <td className="whitespace-nowrap px-5 py-4 text-gray-600">{item.recipient}</td>
                    <td className="max-w-md px-5 py-4"><div className="font-medium text-gray-900">{item.subject}</div><div className="mt-1 line-clamp-2 text-gray-500">{item.message}</div>{item.error && <div className="mt-2 text-xs text-red-700">Error: {item.error}</div>}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-gray-600">{item.date ? new Date(item.date).toLocaleString() : '—'}</td>
                    <td className="whitespace-nowrap px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[item.status] || 'bg-gray-100 text-gray-700'}`}>{item.status === 'test_mode' ? 'Test mode (not sent)' : item.status}</span></td>
                  </tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
