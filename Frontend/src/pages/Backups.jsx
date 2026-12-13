import React, { useState, useEffect } from 'react';
import {
  Database,
  ShieldCheck,
  RotateCcw,
  Trash2,
  Plus,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Clock,
  FileArchive,
  RefreshCw,
  Download,
  X
} from 'lucide-react';
import { backupService, handleApiError } from '../services/api';

const Backups = () => {
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [restoreTarget, setRestoreTarget] = useState(null);

  const fetchBackups = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await backupService.listBackups();
      setBackups(res.data || []);
    } catch (err) {
      setError(handleApiError(err, 'Failed to load backup history.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBackups();
  }, []);

  const showToast = (msg) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(''), 5000);
  };

  const handleCreateBackup = async () => {
    try {
      setCreating(true);
      setError('');
      const res = await backupService.createBackup();
      showToast(`Backup ${res.data?.backup?.backupId || ''} created successfully.`);
      await fetchBackups();
    } catch (err) {
      setError(handleApiError(err, 'Failed to create database backup.'));
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async (backupId) => {
    try {
      setBusyId(backupId);
      setError('');
      const res = await backupService.verifyBackup(backupId);
      const v = res.data?.verification;
      showToast(
        `Integrity verified (${v?.totalCollections || 0} collections, ${v?.totalDocuments || 0} records).`
      );
    } catch (err) {
      setError(handleApiError(err, 'Backup integrity verification failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleTestRestore = async (backupId) => {
    if (
      !window.confirm(
        'Restore this backup into a separate isolated verification database (production data will NOT be modified)?'
      )
    ) {
      return;
    }
    try {
      setBusyId(backupId);
      setError('');
      const targetDbName = `hostelpro_verify_${Date.now()}`;
      const res = await backupService.restoreTestBackup(backupId, { targetDbName });
      const result = res.data?.result;
      showToast(
        `Verified restore into isolated DB "${result?.targetDatabase}" (${result?.totalRestored || 0} documents restored).`
      );
    } catch (err) {
      setError(handleApiError(err, 'Database verification restore failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (backup) => {
    try {
      setBusyId(backup.backupId);
      setError('');
      const response = await backupService.downloadBackup(backup.backupId);
      const url = window.URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = backup.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      showToast(`Downloaded ${backup.filename}.`);
    } catch (err) {
      setError(handleApiError(err, 'Failed to download backup.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    try {
      setBusyId(restoreTarget.backupId);
      setError('');
      const res = await backupService.restoreBackup(restoreTarget.backupId, { confirmOverwrite: true });
      const result = res.data?.result;
      setRestoreTarget(null);
      showToast(`Database restored. Safety backup: ${result?.safetyBackupId || 'created'}.`);
      await fetchBackups();
    } catch (err) {
      setError(handleApiError(err, 'Database restore failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (backupId) => {
    if (!window.confirm('Delete this backup archive? The latest valid backup cannot be deleted if it is the sole copy.')) {
      return;
    }
    try {
      setBusyId(backupId);
      setError('');
      await backupService.deleteBackup(backupId);
      showToast(`Backup ${backupId} deleted.`);
      await fetchBackups();
    } catch (err) {
      setError(handleApiError(err, 'Failed to delete backup.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Data Backup & Recovery</h1>
          <p className="text-sm text-gray-500 mt-1">
            Create and verify full database backups. Restoring replaces current database records after an automatic safety backup.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchBackups}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition text-sm"
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
          <button
            onClick={handleCreateBackup}
            disabled={creating}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition shadow-sm text-sm disabled:opacity-60"
          >
            {creating ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
            <span>{creating ? 'Creating Backup...' : 'Create Backup Now'}</span>
          </button>
        </div>
      </div>

      {success && (
        <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-xl flex items-center gap-3">
          <CheckCircle2 className="text-emerald-600 shrink-0" size={18} />
          <p className="text-sm text-emerald-800 font-medium">{success}</p>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 rounded-xl flex items-center gap-3">
          <AlertCircle className="text-red-500 shrink-0" size={18} />
          <p className="text-sm text-red-700 font-medium">{error}</p>
        </div>
      )}

      <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Backups are stored on the backend filesystem at its configured backup directory. On ephemeral hosting, files may be lost when the service is redeployed; configure persistent storage or download backups to durable storage.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <Database size={22} />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase">Total Backups</p>
            <p className="text-2xl font-bold text-gray-900">{backups.length}</p>
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <ShieldCheck size={22} />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase">Completed</p>
            <p className="text-2xl font-bold text-emerald-600">
              {backups.filter(b => b.status === 'completed').length}
            </p>
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-100 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Clock size={22} />
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase">Last Backup</p>
            <p className="text-sm font-bold text-gray-900 mt-0.5">
              {backups[0]?.createdAt ? new Date(backups[0].createdAt).toLocaleString() : 'None yet'}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex justify-center items-center h-48">
            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
          </div>
        ) : backups.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <FileArchive size={40} className="mx-auto mb-3 text-gray-300" />
            <p className="font-semibold text-gray-800">No backups recorded yet</p>
            <p className="text-sm mt-1">Click &quot;Create Backup Now&quot; to generate a verified database snapshot.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-gray-600 text-xs uppercase tracking-wider border-b border-gray-100">
                  <th className="p-4 font-semibold">Backup ID & Archive</th>
                  <th className="p-4 font-semibold">Size / Docs</th>
                  <th className="p-4 font-semibold">Checksum (SHA-256)</th>
                  <th className="p-4 font-semibold">Status</th>
                  <th className="p-4 font-semibold">Created</th>
                  <th className="p-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {backups.map((b) => (
                  <tr key={b.backupId} className="hover:bg-gray-50/50">
                    <td className="p-4">
                      <p className="font-mono text-xs font-bold text-gray-800">{b.backupId}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{b.filename}</p>
                    </td>
                    <td className="p-4">
                      <p className="font-semibold text-gray-800">{b.fileSizeFormatted || `${b.fileSizeBytes} B`}</p>
                      <p className="text-xs text-gray-500">
                        {b.totalDocuments || 0} docs • {(b.collections || []).length} collections
                      </p>
                    </td>
                    <td className="p-4 font-mono text-xs text-gray-500">
                      {b.checksumSha256 ? `${b.checksumSha256.slice(0, 16)}...` : '—'}
                    </td>
                    <td className="p-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          b.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-700'
                            : b.status === 'failed'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="p-4 text-xs text-gray-600">
                      <div>{new Date(b.createdAt).toLocaleString()}</div>
                      {b.triggeredBy?.name && (
                        <div className="text-gray-400">By {b.triggeredBy.name}</div>
                      )}
                    </td>
                    <td className="p-4">
                      <div className="flex justify-end gap-2">
                          <button
                            onClick={() => handleDownload(b)}
                            disabled={busyId === b.backupId || b.status !== 'completed'}
                            className="text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-50"
                            title="Download backup archive"
                          >
                            <Download size={14} /> Download
                          </button>
                          <button
                            onClick={() => setRestoreTarget(b)}
                            disabled={busyId === b.backupId || b.status !== 'completed'}
                            className="text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-50"
                            title="Restore this backup over the active database"
                          >
                            <RotateCcw size={14} /> Restore
                          </button>
                          <button
                          onClick={() => handleVerify(b.backupId)}
                          disabled={busyId === b.backupId}
                          className="text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-50"
                          title="Verify Checksum & Structure"
                        >
                          <ShieldCheck size={14} /> Verify
                        </button>
                        <button
                          onClick={() => handleTestRestore(b.backupId)}
                          disabled={busyId === b.backupId}
                          className="text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg flex items-center gap-1 disabled:opacity-50"
                          title="Restore into Separate Verification DB"
                        >
                          <RotateCcw size={14} /> Test Restore
                        </button>
                        <button
                          onClick={() => handleDelete(b.backupId)}
                          disabled={busyId === b.backupId}
                          className="text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 px-2 py-1.5 rounded-lg disabled:opacity-50"
                          title="Delete Backup"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="restore-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div><h2 id="restore-title" className="text-lg font-bold text-gray-900">Restore database backup?</h2><p className="mt-2 text-sm text-gray-600">This will replace current database collections and records with the selected snapshot. The system first creates a safety backup of the current database.</p></div>
              <button onClick={() => setRestoreTarget(null)} aria-label="Close restore confirmation" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100"><X size={18}/></button>
            </div>
            <p className="mt-4 break-all rounded-lg bg-gray-50 p-3 font-mono text-xs text-gray-700">{restoreTarget.filename}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setRestoreTarget(null)} disabled={busyId === restoreTarget.backupId} className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700">Cancel</button>
              <button onClick={handleRestore} disabled={busyId === restoreTarget.backupId} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busyId === restoreTarget.backupId ? 'Restoring…' : 'Restore and replace data'}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default Backups;
