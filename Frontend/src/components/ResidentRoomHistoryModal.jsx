import React, { useState, useEffect } from 'react';
import { X, History, ArrowRight, UserCheck, Calendar, Info, LogOut, CheckCircle } from 'lucide-react';
import api, { handleApiError } from '../services/api';

const ResidentRoomHistoryModal = ({ isOpen, onClose, resident }) => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && resident?._id) {
      fetchHistory();
    }
  }, [isOpen, resident]);

  const fetchHistory = async () => {
    try {
      setLoading(true);
      setError('');
      const response = await api.get(`/residents/${resident._id}/room-history`);
      setHistory(response.data);
    } catch (err) {
      setError(handleApiError(err, 'Failed to fetch room history'));
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen || !resident) return null;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex justify-center items-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex justify-between items-start p-6 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <History size={20} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">Room Change History</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Resident: <span className="font-semibold text-gray-700">{resident.userId?.name || resident.registerNumber}</span> • Reg #{resident.registerNumber}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100">
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {error && (
            <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded-md text-sm text-red-700 mb-4">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex justify-center items-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
            </div>
          ) : history.length === 0 ? (
            <div className="text-center py-12 text-gray-400">
              <History size={36} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">No room change history recorded for this resident.</p>
            </div>
          ) : (
            <div className="relative border-l-2 border-indigo-100 ml-4 space-y-6 py-2">
              {history.map((entry) => {
                const isInitial = entry.action === 'Allocated';
                const isTransfer = entry.action === 'Transferred';
                const isCheckout = entry.action === 'Checked-Out';

                const badgeColor = isInitial
                  ? 'bg-green-100 text-green-700 border-green-200'
                  : isTransfer
                  ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
                  : 'bg-amber-100 text-amber-700 border-amber-200';

                return (
                  <div key={entry._id} className="relative pl-6">
                    {/* Timeline dot */}
                    <div className={`absolute -left-[9px] top-1.5 w-4 h-4 rounded-full border-2 border-white shadow-sm ${
                      isInitial ? 'bg-green-500' : isTransfer ? 'bg-indigo-500' : 'bg-amber-500'
                    }`}></div>

                    <div className="bg-gray-50/70 p-4 rounded-xl border border-gray-100 space-y-2 hover:bg-gray-50 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeColor}`}>
                          {entry.action}
                        </span>
                        <span className="text-xs text-gray-500 flex items-center gap-1 font-medium">
                          <Calendar size={13} className="text-gray-400" />
                          {new Date(entry.changeDate || entry.createdAt).toLocaleString()}
                        </span>
                      </div>

                      {/* Room Movement */}
                      <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 pt-1">
                        <span className="text-gray-500 font-normal">
                          {entry.previousRoomNumber ? `Room ${entry.previousRoomNumber}` : 'None (Initial)'}
                        </span>
                        <ArrowRight size={16} className="text-indigo-500" />
                        <span className={entry.newRoomNumber ? 'text-indigo-700' : 'text-gray-500 font-normal'}>
                          {entry.newRoomNumber ? `Room ${entry.newRoomNumber}` : 'Checked-Out'}
                        </span>
                      </div>

                      {/* Reason */}
                      <p className="text-xs text-gray-600 bg-white p-2.5 rounded-lg border border-gray-100">
                        <span className="font-semibold text-gray-500">Reason: </span>
                        {entry.reason || 'No specific reason provided'}
                      </p>

                      {/* Staff/Admin user */}
                      <p className="text-[11px] text-gray-400">
                        Authorized by: <span className="font-medium text-gray-600">{entry.performedBy?.name || 'Administrator'}</span> ({entry.performedBy?.role || 'staff'})
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end p-4 bg-gray-50 border-t border-gray-100 rounded-b-2xl">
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

export default ResidentRoomHistoryModal;

