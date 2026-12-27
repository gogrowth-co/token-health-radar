// Tokens whose issuer failed or was found to have committed fraud (scoring 3.0). A hand-kept list, only from court, regulator or
// bankruptcy records, never from press or opinion (Gabriel 2026-12-27). It limits the overall score; no other rule reads it.
export interface FailedIssuer { who: string; what: string; source: string }
export const FAILED_ISSUERS: Record<string, FailedIssuer> = {
  'ftx-token': { who: 'FTX', what: 'FTX went bankrupt in November 2022', source: 'https://restructuring.ra.kroll.com/ftx/' },
  'celsius-degree-token': { who: 'Celsius', what: 'Celsius went bankrupt in July 2022', source: 'https://cases.stretto.com/celsius/' },
  'terra-luna': { who: 'Terraform Labs', what: 'Terraform Labs was found liable for fraud in April 2024', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'terrausd': { who: 'Terraform Labs', what: 'Terraform Labs was found liable for fraud in April 2024', source: 'https://www.sec.gov/newsroom/press-releases/2024-73' },
  'safemoon-2': { who: 'SafeMoon', what: 'SafeMoon filed for bankruptcy in December 2023', source: 'https://www.justice.gov/usao-edny' },
};
