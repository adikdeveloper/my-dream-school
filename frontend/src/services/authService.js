import axios from 'axios';
import { getApiBaseUrl } from '../config/branches';

// Create axios instance
const api = axios.create({
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add token to requests
api.interceptors.request.use(
  (config) => {
    // Tanlangan filialning API manziliga yuboramiz
    config.baseURL = getApiBaseUrl();

    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // If the data is FormData, let axios set the Content-Type with boundary
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Handle token expiration
// Eslatma: /auth/login dagi 401 (noto'g'ri parol) da login sahifasidan
// haydab yubormaymiz — aks holda xatolik matni ko'rinmay qoladi.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const config = error.config;
    const transient = [502, 503, 504].includes(status) ||
      (!status && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error.code));
    if (config?.method === 'get' && !config.retriedAfterUnavailable && !config.signal?.aborted && transient) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      return api.request({ ...config, retriedAfterUnavailable: true });
    }
    const url = error.config?.url || '';
    const isAuthCall = url.includes('/auth/login') || url.includes('/auth/me');
    if (status === 401 && !isAuthCall &&
        config?.headers?.Authorization === `Bearer ${localStorage.getItem('token')}`) {
      localStorage.removeItem('token');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

const authService = {
  // Login user (Render free uyg'onishi 50s+ olishi mumkin — timeout katta)
  login: async (phone, password, recaptchaToken) => {
    const config = { timeout: 60000 };
    if (recaptchaToken) config.headers = { 'X-Recaptcha-Token': recaptchaToken };
    const response = await api.post('/auth/login', { phone, password, recaptchaToken }, config);
    return response.data;
  },

  // Register user (admin only)
  register: async (userData) => {
    const response = await api.post('/auth/register', userData);
    return response.data;
  },

  // Get current user
  getCurrentUser: async () => {
    const response = await api.get('/auth/me');
    return response.data;
  },

  // Logout
  logout: () => {
    localStorage.removeItem('token');
  }
};

export default authService;
export { api };
