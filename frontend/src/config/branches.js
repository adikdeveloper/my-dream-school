// Ikki filial uchun API manzillari.
// Har bir filialning o'z backend'i (Render) va o'z MongoDB bazasi bo'ladi.
// Manzillarni Vercel Environment Variables orqali ham berish mumkin:
//   REACT_APP_BRANCH_1_API_URL, REACT_APP_BRANCH_2_API_URL
//   REACT_APP_BRANCH_1_NAME,    REACT_APP_BRANCH_2_NAME
const BRANCH_STORAGE_KEY = 'selectedBranch';

const normalizeApiUrl = (url) => {
  const normalized = String(url || '').trim().replace(/\/+$/, '');
  if (!normalized) return '';
  return /\/api$/i.test(normalized) ? normalized : `${normalized}/api`;
};

const BRANCHES = [
  {
    id: 'main',
    name: process.env.REACT_APP_BRANCH_1_NAME || 'Asosiy filial',
    apiUrl: normalizeApiUrl(
      process.env.REACT_APP_BRANCH_1_API_URL ||
      process.env.REACT_APP_API_URL ||
      'https://my-dream-school.onrender.com/api'
    )
  },
  {
    id: 'ellikqala',
    name: process.env.REACT_APP_BRANCH_2_NAME || 'Ellikqala filiali',
    apiUrl: normalizeApiUrl(
      process.env.REACT_APP_BRANCH_2_API_URL ||
      'https://my-dream-school-ellikqala.onrender.com/api'
    )
  }
];

export const getBranches = () => BRANCHES;

export const getBranchById = (id) => BRANCHES.find((branch) => branch.id === id) || null;

const detectBranchFromHostname = () => {
  if (typeof window === 'undefined' || !window.location) return 'main';
  const hostname = String(window.location.hostname || '').toLowerCase();
  if (hostname === 'ellikqala' || hostname.startsWith('ellikqala.')) {
    return 'ellikqala';
  }
  return 'main';
};

export const getSelectedBranchId = () => {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(BRANCH_STORAGE_KEY);
      if (saved && getBranchById(saved)) return saved;
    } catch (error) {
      // localStorage o'qib bo'lmasa hostname bo'yicha tanlaymiz
    }
  }
  return detectBranchFromHostname();
};

export const getSelectedBranch = () => {
  const branch = getBranchById(getSelectedBranchId());
  return branch || BRANCHES[0];
};

export const setSelectedBranchId = (id) => {
  const branch = getBranchById(id);
  if (!branch) return false;
  try {
    window.localStorage.setItem(BRANCH_STORAGE_KEY, branch.id);
  } catch (error) {
    // localStorage yozib bo'lmasa ham sessiya davomida ishlaydi
  }
  return true;
};

export const getApiBaseUrl = () => getSelectedBranch().apiUrl;

export const getFileBaseUrl = () => getApiBaseUrl().replace(/\/api$/i, '').replace(/\/+$/, '');
