'use strict';
/* Made-up statements, one per layout, as the lines the PDF reader produces (tabs are wide gaps).
   No real bank, person, shop or account. */
exports.card = `
EXAMPLE CARD SERVICES\tAccount number ending in: 1111
Billing Period: 05/28/26-06/27/26
New balance as of 06/27/26:\t$95.40
Minimum payment due:\t$25.00
Payment due date:\t07/24/26
Previous balance\t$100.00
Payments\t-$131.10
Purchases\t+$138.50
Credit Limit\t$5,000
Page 1 of 2
Sale\tPost
Date\tDate\tDescription\tAmount
Payments, Credits and Adjustments
06/03\tONLINE PAYMENT, THANK YOU\t-$100.00
06/12\tONLINE PAYMENT, THANK YOU\t-$31.10
06/20\t06/21\tBIGMART MKTPL*ZZ99YY881 SEATTLE WA\t-$12.00
Standard Purchases
05/30\t05/30\tEXAMPLE FUEL #0101\tSPRINGFIELD\tID\t$31.10
06/05\t06/06\tEXAMPLE DINER\tSPRINGFIELD\tID\t$18.50
06/10\t06/10\tBIGMART MKTPL*CX82Z4IS3 SEATTLE WA\t$74.90
06/14\t06/15\tEXAMPLE ARCADE 77123 SPRINGFIELD ID\t$7.00
06/14\t06/15\tEXAMPLE ARCADE 77123 SPRINGFIELD ID\t$7.00
TOTAL FEES FOR THIS PERIOD\t$0.00
`.trim().split('\n');
exports.cardBefore = `
Account number ending in: 1111
Billing Period: 04/28/26-05/27/26
Previous balance\t$25.00
New balance as of 05/27/26:\t$100.00
Minimum payment due:\t$25.00
Credit Limit\t$5,000
Payments, Credits and Adjustments
05/04\tONLINE PAYMENT, THANK YOU\t-$25.00
Standard Purchases
05/08\t05/08\tEXAMPLE GROCER\tSPRINGFIELD\tID\t$60.00
05/19\t05/19\tEXAMPLE FUEL #0101\tSPRINGFIELD\tID\t$40.00
`.trim().split('\n');
exports.cardWords = `
Example Rewards Card ending in 4444
May 20, 2026 - Jun 20, 2026 | 32 days in Billing Cycle
Payment Due Date\tFor online and phone payments, the\tPrevious Balance\t$20.00
Jul 14, 2026\ton the statement closing date when\tPayments\t- $55.00
New Balance\tMinimum Payment Due\tCash Advances\t+ $0.00
$45.25\t$25.00\tFees Charged\t+ $0.00
New Balance\t= $45.25
Credit Limit\t$2,000.00
PAT SMITH #4444: Payments, Credits and Adjustments
Trans Date\tPost Date\tDescription\tAmount
May 22\tMay 23\tEXAMPLE MOBILE PYMT\t- $20.00
Jun 4\tJun 5\tEXAMPLE MOBILE PYMT\t- $35.00
PAT SMITH #4444: Transactions
Trans Date\tPost Date\tDescription\tAmount
May 19\tMay 20\tEXAMPLE FUEL #00470 SPRINGFIELD ID\t$35.00
Jun 11\tJun 14\tEXAMPLE GROCER #0154 SPRINGFIELD ID\t$25.25
Jun 18\tJun 19\tEXAMPLE THEATER SPRINGFIELD ID\t$20.00
Total Transactions for This Period\t$80.25
`.trim().split('\n');
exports.checking = `
EXAMPLE COMMUNITY BANK
Statement Dates 06/01/26 to 06/30/26 (30 days)
FREE CHECKING - XXXXXX2222
Previous Balance\t$2,000.00\tAverage Ledger\t$2,100.00
Deposits/Credits (2)\t$1,240.00\tAverage Collected\t$2,100.00
Checks/Debits (7)\t$1,456.60
Ending Balance\t$1,783.40
Transaction Activity
Date Description\tDebits\tCredits\tBalance
06/02 EXAMPLE HOMES RENT WEB PAT SMITH 3FJYD9\t-$900.00\t$1,100.00
06/04 EXAMPLE VISA CARD PAYMENT WEB PAT SMITH 9917\t-$100.00\t$1,000.00
06/05 EXAMPLE MFG PAYROLL PPD PAT SMITH\t$1,200.00\t$2,200.00
06/08 EXAMPLE CHURCH DONATION WEB PAT SMITH 171\t-$120.00\t$2,080.00
06/11 zel* SAMJONES ABCT22XP2ZPL\t$40.00\t$2,120.00
06/15 EXAMPLE VISA CARD PAYMENT WEB PAT SMITH 9918\t-$31.10\t$2,088.90
06/16 EXAMPLE POWER CO. BILL WEB PAT SMITH 5561500\t-$65.50\t$2,023.40
06/22 Example Savings FITransfer WEB PAT SMITH\t-$200.00\t$1,823.40
06/25 EXAMPLE GYM PPD PAT SMITH\t-$40.00\t$1,783.40
Date\tCheck No\tAmount\tDate\tCheck No\tAmount
06/30/26\t$50.00\t06/30/26\t$30.00
`.trim().split('\n');
exports.savings = `
Pat Smith\tDate 6/30/26\tPage 1
Example High Yield Savings\tNumber of Enclosures\t0
Account Number\tLast Four 3333\tStatement Dates 6/01/26 thru 6/30/26
Previous Balance\t5,000.00\tDays in the statement period\t30
2 Deposits/Credits\t200.00\tAverage Ledger\t5,060.00
Checks/Debits\t.00\tAverage Collected\t5,060.00
Interest Paid\t14.25\tAnnual Percentage Yield Earned\t3.40%
Ending Balance\t5,214.25
DEPOSITS AND ADDITIONS
Date\tDescription\tAmount
6/22\tFITransfer Example Community\t200.00
WEB
6/30\tInterest Deposit\t14.25
DAILY BALANCE INFORMATION
Date\tBalance\tDate\tBalance
6/01\t5,000.00\t6/22\t5,200.00
INTEREST RATE SUMMARY
6/01\t3.350000%
`.trim().split('\n');
exports.newYear = `
Account number ending in 1111
Billing Period: 12/20/25-01/19/26
Previous balance\t$0.00
New balance\t$30.00
Minimum payment due\t$25.00
12/30\t12/31\tEXAMPLE FUEL #0101\tSPRINGFIELD\tID\t$10.00
01/04\t01/05\tEXAMPLE DINER\tSPRINGFIELD\tID\t$20.00
`.trim().split('\n');
/* A rewards box printed beside the list lands on the same lines. */
exports.cardBeside = `
EXAMPLE CARD SERVICES
Card number ending in: 8888
Billing Period: 05/28/26-06/27/26
New balance as of 06/27/26:\t$45.00
Minimum payment due:\t$25.00
Previous balance\t$100.00
Credit limit\t$2,000.00
Payments, Credits and Adjustments
06/03\tONLINE PAYMENT, THANK YOU\t-$60.00
06/10\tONLINE PAYMENT, THANK YOU\t-$25.00\tYour 2026 example reward
certificate amount................................ -$12.00
06/15\tONLINE PAYMENT, THANK YOU\t-$15.00\tEarned this period.................................. +$1.68
Standard Purchases
06/12\t06/12\tEXAMPLE FUEL #0101\tSPRINGFIELD\tID\t$20.00\t5% on gas at Example ............................. +$1.00
06/20\t06/20\tEXAMPLE DINER\tSPRINGFIELD\tID\t$25.00
3% on restaurants .................................. +$0.68
`.trim().split('\n');
