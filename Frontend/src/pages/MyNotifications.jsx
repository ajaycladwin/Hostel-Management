import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { notificationService } from '../services/api';

export default function MyNotifications() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await notificationService.getNotifications();
      setNotifications(response.data || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load your notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const markRead = async (id) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications(items => items.map(item => item._id === id ? { ...item, read: true } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not update this notification.');
    }
  };

  const markAllRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications(items => items.map(item => ({ ...item, read: true })));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not update your notifications.');
    }
  };

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-indigo-700"><Bell size={20} /><span className="text-sm font-semibold uppercase tracking-wide">Your account</span></div>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">My Notifications</h1>
          <p className="mt-1 text-sm text-gray-500">Recent updates for your account.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={16} /> Refresh</button>
          <button onClick={markAllRead} disabled={!notifications.some(item => !item.read)} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"><CheckCheck size={16} /> Mark all read</button>
        </div>
      </header>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="space-y-3">
        {loading ? <div className="rounded-xl border bg-white p-8 text-center text-gray-500">Loading notifications…</div>
          : notifications.length === 0 ? <div className="rounded-xl border bg-white p-8 text-center text-gray-500">You have no notifications yet.</div>
            : notifications.map(item => <article key={item._id} className={`rounded-xl border bg-white p-5 shadow-sm ${item.read ? 'border-gray-200' : 'border-indigo-200 ring-1 ring-indigo-50'}`}>
              <div className="flex items-start justify-between gap-4">
                <div><h2 className="font-semibold text-gray-900">{item.title}</h2><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-gray-600">{item.message}</p><time className="mt-3 block text-xs text-gray-400">{item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}</time></div>
                {!item.read && <button onClick={() => markRead(item._id)} className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">Mark read</button>}
              </div>
            </article>)}
      </div>
    </section>
  );
}
