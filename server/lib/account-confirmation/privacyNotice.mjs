import { brandText } from '../companyProfileCore.mjs';

export const PRIVACY_NOTICE_STATUS = 'unreviewed';
export const PRIVACY_NOTICE_UPDATED_AT = '2026-07-31';

const PRIVACY_NOTICE_CONTENT = `This notice describes what personal data the Avatar Account Confirmation portal (the page you are using now) collects when you confirm or dispute your account statement, and how it is used. It does not cover any of Avatar's other business systems.

What we collect
- Your phone number, from Avatar's existing business records for your firm -- you are not asked to newly submit it here.
- The one-time verification code sent to that phone, and whether it was entered correctly.
- The statement data you are viewing: your outstanding balance and the individual transactions that make it up, from Avatar's own accounting records.
- If you confirm or dispute a statement: the name and role/capacity of the person doing so, and, if you choose to provide them, an alternate mobile number, email address, or GSTIN confirmation.
- If you raise a dispute: the details you enter (reason, amount, explanation, payment reference) and any photo or PDF evidence you choose to upload.
- Technical data attached automatically to each action you take here: your device's IP address, browser user-agent string, and the time of the action.

How we use it
- To verify you are authorized to view and respond on behalf of your firm, before showing any balance information.
- To record your confirmation or dispute as evidence, in case it is later needed to resolve a disagreement about what was agreed.
- To notify the relevant Avatar accountant/admin staff when you confirm or dispute a statement, so they can act on it.
- To contact you about this statement, by phone call or, only where Avatar has separately enabled it for your firm, WhatsApp.

Who can see it
- Only Avatar staff with a specific internal permission for this system. This portal never shows one firm's data to another.
- If WhatsApp delivery is enabled for a message to you, that message passes through Meta's WhatsApp Business Platform to reach your phone, acting purely as the delivery channel.
- We do not sell your data and do not share it with any other outside party.

How long we keep it
- As of this draft, this system does not yet have a defined automatic-deletion schedule. Statements, confirmations, disputes, and the surrounding evidence trail are kept so they remain available if a balance is ever disputed later. This retention approach has not yet been reviewed by legal counsel and may change.

Your choices
- You can dispute specific items instead of confirming in full, any time before you submit.
- Once submitted, a confirmation or dispute cannot be edited from this portal -- to correct something afterward, please contact the Avatar office.
- For any question about your data, or to ask what Avatar holds about you, please contact the Avatar office directly.

This notice is a functional draft written to describe what the system actually does. It has not yet been reviewed or approved by qualified legal counsel and should not be relied upon as a final, legally binding privacy policy until that review is complete.`;

export function getPrivacyNotice() {
  return { content: brandText(PRIVACY_NOTICE_CONTENT), status: PRIVACY_NOTICE_STATUS, updatedAt: PRIVACY_NOTICE_UPDATED_AT };
}
