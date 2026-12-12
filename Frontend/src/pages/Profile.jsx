import React, { useEffect, useState } from 'react';
import { 
  User, 
  Mail, 
  Shield, 
  LogOut, 
  History, 
  Calendar, 
  ArrowRight, 
  Bed, 
  AlertCircle, 
  Bell, 
  Phone, 
  CheckCircle2, 
  Loader2, 
  Save, 
  Check, 
  Info 
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api, { notificationService, handleApiError } from '../services/api';

const Profile = () => {
  const [user, setUser] = useState(null);
  const [roomHistory, setRoomHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const navigate = useNavigate();

  // Notification Preferences State
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [smsNotifications, setSmsNotifications] = useState(true);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsSuccess, setPrefsSuccess] = useState('');
  const [prefsError, setPrefsError] = useState('');

  useEffect(() => {
    const userData = localStorage.getItem('user');
    if (userData) {
      try {
        const parsed = JSON.parse(userData);
        setUser(parsed);
        if (parsed.role === 'resident') {
          fetchMyRoomHistory();
        }
      } catch (e) {
        console.error('Failed to parse user data');
      }
    }
    fetchPreferences();
  }, []);

  const fetchPreferences = async () => {
    try {
      const res = await notificationService.getPreferences();
      if (res.data) {
        setEmailNotifications(res.data.preferences?.emailNotifications !== false);
        setSmsNotifications(res.data.preferences?.smsNotifications !== false);
        setPhoneNumber(res.data.phone || '');
      }
    } catch (err) {
      console.warn('Could not load preferences:', err.message);
    }
  };

  const fetchMyRoomHistory = async () => {
    try {
      setLoadingHistory(true);
      const res = await api.get('/residents/my/room-history');
      setRoomHistory(res.data);
    } catch (err) {
      console.error('Failed to fetch personal room history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setPrefsError('');
    setPrefsSuccess('');
    try {
      setSavingPrefs(true);
      await notificationService.updatePreferences({
        emailNotifications,
        smsNotifications,
        phone: phoneNumber
      });
      setPrefsSuccess('Notification preferences saved successfully.');
      setTimeout(() => setPrefsSuccess(''), 4000);
    } catch (err) {
      setPrefsError(handleApiError(err, 'Failed to save notification preferences.'));
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  if (!user) return <div className="p-8 text-center text-gray-500">Loading profile...</div>;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-800">User Profile</h1>
      
      {/* Profile Card */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="h-32 bg-gradient-to-r from-indigo-500 to-purple-600"></div>
        <div className="px-8 pb-8">
          <div className="relative flex justify-between items-end -mt-12 mb-6">
            <div className="w-24 h-24 rounded-full bg-white border-4 border-white shadow-md flex items-center justify-center text-indigo-600">
              <User size={48} />
            </div>
            <button 
              onClick={handleLogout}
              className="bg-red-50 text-red-600 hover:bg-red-100 px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <LogOut size={16} /> Logout
            </button>
          </div>
          
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">{user.name || 'User'}</h2>
              <p className="text-gray-500 flex items-center gap-1 mt-1 capitalize">
                <Shield size={14} /> {user.role || 'resident'}
              </p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-gray-100">
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Email Address</label>
                <div className="flex items-center gap-2 text-gray-900 bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <Mail size={18} className="text-gray-400" />
                  {user.email || 'No email provided'}
                </div>
              </div>
              
              <div>
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1 block">Account Status</label>
                <div className="flex items-center gap-2 text-gray-900 bg-gray-50 p-3 rounded-lg border border-gray-100">
                  <div className="w-2 h-2 rounded-full bg-green-500"></div>
                  Active
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Notification Preferences Section */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 space-y-5">
        <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
          <Bell size={20} className="text-indigo-600" />
          <h2 className="text-lg font-bold text-gray-900">Notification Preferences</h2>
        </div>

        {prefsSuccess && (
          <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3.5 rounded-md flex items-center gap-2 text-sm text-emerald-800">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span>{prefsSuccess}</span>
          </div>
        )}

        {prefsError && (
          <div className="bg-red-50 border-l-4 border-red-500 p-3.5 rounded-md flex items-center gap-2 text-sm text-red-700">
            <AlertCircle size={18} className="text-red-500 shrink-0" />
            <span>{prefsError}</span>
          </div>
        )}

        <form onSubmit={handleSavePreferences} className="space-y-5">
          {/* Email Notifications Toggle */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl bg-gray-50/70 border border-gray-100">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-gray-900">
                <Mail size={16} className="text-indigo-600" />
                <span>Email Notifications</span>
              </div>
              <p className="text-xs text-gray-500">
                Receive email alerts for new bills, payment plans, due reminders, room changes, and maintenance updates.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
              <input 
                type="checkbox" 
                checked={emailNotifications} 
                onChange={(e) => setEmailNotifications(e.target.checked)}
                className="sr-only peer" 
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
            </label>
          </div>

          {/* SMS Notifications Toggle */}
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl bg-gray-50/70 border border-gray-100">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-gray-900">
                <Phone size={16} className="text-indigo-600" />
                <span>SMS Notifications</span>
              </div>
              <p className="text-xs text-gray-500">
                Receive concise SMS text messages for urgent payment confirmations, bill due reminders, and room changes.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
              <input 
                type="checkbox" 
                checked={smsNotifications} 
                onChange={(e) => setSmsNotifications(e.target.checked)}
                className="sr-only peer" 
              />
              <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
            </label>
          </div>

          {/* Phone Number Input */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
              Mobile Phone Number (for SMS Delivery)
            </label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+1234567890 or 10-digit mobile number"
                className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
            </div>
            <p className="text-[11px] text-gray-400 mt-1">
              Include country code (e.g. +1 or +91) for international SMS dispatch.
            </p>
          </div>

          {/* Security & Audit Policy Disclaimer */}
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-800">
            <Info size={16} className="text-amber-600 mt-0.5 shrink-0" />
            <div>
              <span className="font-semibold">Security & Payment Policy: </span>
              In accordance with financial compliance rules, critical receipts for verified online payments and essential security account notices are always dispatched regardless of optional marketing preferences.
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingPrefs}
              className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white font-semibold rounded-lg hover:bg-indigo-700 transition shadow-sm text-sm disabled:opacity-50"
            >
              {savingPrefs ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              <span>Save Preferences</span>
            </button>
          </div>
        </form>
      </div>

      {/* Resident Room Change History Section */}
      {user.role === 'resident' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
            <History size={20} className="text-indigo-600" />
            <h2 className="text-lg font-bold text-gray-900">Room Allocation & Change History</h2>
          </div>

          {loadingHistory ? (
            <div className="py-8 flex justify-center items-center">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-600"></div>
            </div>
          ) : roomHistory.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              <Bed size={32} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">No room allocation or change history recorded yet.</p>
            </div>
          ) : (
            <div className="relative border-l-2 border-indigo-100 ml-4 space-y-5 py-2">
              {roomHistory.map((entry) => {
                const isInitial = entry.action === 'Allocated';
                const isTransfer = entry.action === 'Transferred';
                const badgeColor = isInitial
                  ? 'bg-green-100 text-green-700 border-green-200'
                  : isTransfer
                  ? 'bg-indigo-100 text-indigo-700 border-indigo-200'
                  : 'bg-amber-100 text-amber-700 border-amber-200';

                return (
                  <div key={entry._id} className="relative pl-6">
                    <div className={`absolute -left-[9px] top-1.5 w-4 h-4 rounded-full border-2 border-white shadow-sm ${
                      isInitial ? 'bg-green-500' : isTransfer ? 'bg-indigo-500' : 'bg-amber-500'
                    }`}></div>

                    <div className="bg-gray-50/70 p-4 rounded-xl border border-gray-100 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeColor}`}>
                          {entry.action}
                        </span>
                        <span className="text-xs text-gray-500 flex items-center gap-1 font-medium">
                          <Calendar size={13} className="text-gray-400" />
                          {new Date(entry.changeDate || entry.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                        <span className="text-gray-500 font-normal">
                          {entry.previousRoomNumber ? `Room ${entry.previousRoomNumber}` : 'Initial Allocation'}
                        </span>
                        <ArrowRight size={16} className="text-indigo-500" />
                        <span className={entry.newRoomNumber ? 'text-indigo-700' : 'text-gray-500 font-normal'}>
                          {entry.newRoomNumber ? `Room ${entry.newRoomNumber}` : 'Checked-Out'}
                        </span>
                      </div>

                      <p className="text-xs text-gray-600 bg-white p-2.5 rounded-lg border border-gray-100">
                        <span className="font-semibold text-gray-500">Reason: </span>
                        {entry.reason || 'No specific reason recorded'}
                      </p>

                      <p className="text-[11px] text-gray-400">
                        Authorized by: <span className="font-medium text-gray-600">{entry.performedBy?.name || 'Administrator'}</span>
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Profile;
