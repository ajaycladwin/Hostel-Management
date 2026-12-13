import axios from 'axios';

// Normalize the API base URL to ensure trailing slashes are trimmed and /api path is present
const rawUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const cleanUrl = rawUrl.replace(/\/+$/, '');
const baseURL = cleanUrl.endsWith('/api') ? cleanUrl : `${cleanUrl}/api`;

const api = axios.create({
  baseURL,
});

// Helper function to handle and normalize API errors
export const handleApiError = (error, defaultMessage = 'An unexpected error occurred') => {
  if (!error.response) {
    return 'Unable to connect to the server. Please make sure the backend is running.';
  }
  
  const status = error.response.status;
  const backendMessage = error.response.data?.message;

  if (status === 401) {
    return backendMessage || 'Your session has expired. Please log in again.';
  }
  if (status === 403) {
    return backendMessage || 'You do not have permission to access this section.';
  }
  if (status === 404) {
    return backendMessage || 'The requested resource was not found.';
  }
  if (status >= 500 && status !== 502 && status !== 503) {
    return 'Server error. Please try again later.';
  }
  return backendMessage || defaultMessage;
};

// Add a request interceptor to attach the JWT token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Add a response interceptor to handle 401 Unauthorized errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      // Clear token and redirect to login if unauthorized (do not reload if already on /login)
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Helper methods for Expense & Financial services
export const expenseService = {
  getExpenses: (params) => api.get('/expenses', { params }),
  getExpenseById: (id) => api.get(`/expenses/${id}`),
  createExpense: (data) => api.post('/expenses', data),
  updateExpense: (id, data) => api.put(`/expenses/${id}`, data),
  deleteExpense: (id) => api.delete(`/expenses/${id}`),
  getSummary: () => api.get('/expenses/summary'),
  getCategoryBreakdown: (params) => api.get('/expenses/category-breakdown', { params }),
  exportCSV: (params) => api.get('/expenses/export/csv', { params, responseType: 'blob' })
};

export const reportService = {
  getFinancialSummary: (params) => api.get('/reports/financial-summary', { params }),
  exportFinancialSummaryCSV: (params) => api.get('/reports/financial-summary/csv', { params, responseType: 'blob' })
};

export const notificationService = {
  getNotifications: () => api.get('/notifications'),
  getAdminHistory: (params) => api.get('/notifications/admin/history', { params }),
  markAsRead: (id) => api.patch(`/notifications/${id}/read`),
  markAllAsRead: () => api.patch('/notifications/read-all'),
  getPreferences: () => api.get('/notifications/preferences'),
  updatePreferences: (data) => api.patch('/notifications/preferences', data),
  testEmail: (data) => api.post('/notifications/test-email', data),
  testSms: (data) => api.post('/notifications/test-sms', data)
};

export const backupService = {
  listBackups: () => api.get('/backups'),
  createBackup: () => api.post('/backups'),
  verifyBackup: (id) => api.get(`/backups/${id}/verify`),
  restoreBackup: (id, data) => api.post(`/backups/${id}/restore`, data),
  restoreTestBackup: (id, data) => api.post(`/backups/${id}/restore-test`, data),
  downloadBackup: (id) => api.get(`/backups/${id}/download`, { responseType: 'blob' }),
  deleteBackup: (id) => api.delete(`/backups/${id}`)
};

export const billService = {
  getPaymentHistory: () => api.get('/bills/payments/history')
};

export default api;
