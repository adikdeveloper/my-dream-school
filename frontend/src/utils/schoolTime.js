// Maktab vaqti — UTC+5 (Toshkent). Brauzer vaqt zonasi qanday bo'lishidan
// qat'i nazar maktab vaqti bilan ishlash uchun yordamchilar.

export const SCHOOL_TZ_OFFSET_MINUTES = 5 * 60;

// Berilgan instantni shunday Date ga aylantiradi-ki, uning local getter'lari
// (getHours, getMinutes, getDay, getDate, toLocaleDateString) maktab vaqtini ko'rsatadi.
export const toSchoolDate = (date = new Date()) => {
  const value = date instanceof Date ? date : new Date(date);
  return new Date(value.getTime() + (SCHOOL_TZ_OFFSET_MINUTES + value.getTimezoneOffset()) * 60000);
};

// "YYYY-MM-DD" — maktab vaqti bo'yicha sana kaliti
export const schoolDateKey = (date = new Date()) => {
  const value = toSchoolDate(date);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Hafta kuni inglizcha (Monday..Sunday) — jadval kalitlari bilan mos
export const schoolWeekday = (date = new Date()) => (
  toSchoolDate(date).toLocaleDateString('en-US', { weekday: 'long' })
);
