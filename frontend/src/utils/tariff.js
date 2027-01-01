// Pro tarif obunasi narxi va paketlari (faqat naqd pul orqali to'lanadi)
export const PRO_PLAN_PRICE = 25000;
export const PRO_PLAN_PRICE_LABEL = "25 000 so'm";
export const PRO_PLAN_PERIOD_LABEL = '/ oy';

export const PRO_PACKAGES = [
  {
    months: 1,
    label: '1 oy',
    price: 25000,
    priceLabel: "25 000 so'm",
    perMonthLabel: "25 000 so'm",
    savingLabel: '',
    discountPercent: 0
  },
  {
    months: 3,
    label: '3 oy',
    price: 65000,
    priceLabel: "65 000 so'm",
    perMonthLabel: "21 667 so'm",
    savingLabel: "10 000 so'm tejash",
    discountPercent: 13
  },
  {
    months: 6,
    label: '6 oy',
    price: 120000,
    priceLabel: "120 000 so'm",
    perMonthLabel: "20 000 so'm",
    savingLabel: "30 000 so'm tejash",
    discountPercent: 20
  }
];

export const getProPackage = (months) => (
  PRO_PACKAGES.find((pkg) => pkg.months === Number(months)) || PRO_PACKAGES[0]
);

const tariff = {
  PRO_PLAN_PRICE,
  PRO_PLAN_PRICE_LABEL,
  PRO_PLAN_PERIOD_LABEL,
  PRO_PACKAGES,
  getProPackage
};

export default tariff;
