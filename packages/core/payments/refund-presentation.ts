export type RefundTiming = {
  etaMinDays?: number;
  etaMaxDays?: number;
  method?: string;
  estimate?: boolean;
  approved?: boolean;
  basis?: string;
  workingDays?: boolean;
  startsFrom?: string;
  policyVersion?: string;
};
/** A provider's processed state never establishes credit to the patient's bank account. */
export function refundTimingText(
  info: RefundTiming | null | undefined,
  status: string | undefined,
  language: 'en' | 'hi',
  source: 'provider' | 'hospital' = 'provider',
) {
  const hi = language === 'hi';
  if (source === 'hospital')
    return hi
      ? 'अस्पताल से की जाने वाली धनवापसी की दर्ज स्थिति देखें। भुगतान की जानकारी के लिए बिलिंग विभाग से संपर्क करें।'
      : 'Check the recorded status for hospital refunds. Contact billing for payout details.';
  if (status === 'processed')
    return hi
      ? 'भुगतान प्रदाता ने धनवापसी संसाधित होने की पुष्टि की है। खाते में जमा होने की जानकारी अपने बैंक या मूल भुगतान माध्यम में देखें।'
      : 'The payment provider reports the refund as processed. Check your bank or original payment method for the credit.';
  if (status === 'failed')
    return hi
      ? 'धनवापसी पर ध्यान देने की आवश्यकता है। जानकारी के लिए रिसेप्शन से संपर्क करें।'
      : 'The refund needs attention. Contact reception for an update.';
  const min = info?.etaMinDays,
    max = info?.etaMaxDays;
  if (
    info?.approved === true &&
    info.estimate === true &&
    info.basis === 'published_policy' &&
    info.workingDays === true &&
    info.startsFrom === 'refund_initiation' &&
    Number.isInteger(min) &&
    Number.isInteger(max) &&
    min! >= 0 &&
    max! >= min! &&
    max! <= 60
  ) {
    const range = min === max ? String(min) : `${min}–${max}`;
    return hi
      ? `स्वीकृत नीति के अनुसार धनवापसी शुरू होने के बाद अनुमानित समय ${range} कार्यदिवस है। बैंक में राशि जमा होने का समय निश्चित नहीं है।`
      : `The approved policy estimates ${range} working days after the refund is initiated. Bank-credit timing is not guaranteed.`;
  }
  return hi
    ? 'धनवापसी का अनुमानित समय अभी उपलब्ध नहीं है। मौजूदा स्थिति देखें या रिसेप्शन से संपर्क करें।'
    : 'A reliable refund estimate is not available yet. Check the current status or contact reception.';
}
