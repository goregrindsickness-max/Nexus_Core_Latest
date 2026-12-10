export const PLATFORM_PAYOUT_FEE_RATE = 0.0777;
export const SELLER_NET_SHARE_RATE = 0.9223;

export const PLATFORM_TRANSACTION_FEES = {
  ticketing: {
    fixed: 0.30, // Flat currency addition per ticket item
    percentage: PLATFORM_PAYOUT_FEE_RATE, // 7.77% platform fee on face-value gross
  },
  merchandise: {
    percentage: PLATFORM_PAYOUT_FEE_RATE, // 7.77% platform fee on gross merch sales
  },
  payout: {
    percentage: PLATFORM_PAYOUT_FEE_RATE, // 7.77% standard protected payout release fee
  },
  creative: {
    percentage: PLATFORM_PAYOUT_FEE_RATE, // 7.77% platform fee on creative & crew milestones
  },
};
