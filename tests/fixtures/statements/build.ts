/**
 * Made-up statements in the same row layout the PDF reader produces for each bank.
 * The people, account numbers, merchants and amounts are invented.
 */
import type { PdfRow } from '../../../src/lib/statements/types';

type Cell = [number, string];
function rows(page: number, lines: Cell[][], startY = 760, step = 14): PdfRow[] {
  return lines.map((cells, i) => ({ page, y: startY - i * step, cells: cells.map(([x, text]) => ({ x, text })) }));
}

export function capitalOneRows(): PdfRow[] {
  return [
    ...rows(1, [
      [[115, 'Discover it Card ending in 4242']],
      [[115, 'CARDMEMBER SINCE 2020']],
      [[115, 'OPEN TO CLOSE DATE: 12/08/2026 - 01/08/2027']],
      [[42, 'Account Summary'], [176, '12/08/2026 - 01/08/2027'], [292, 'Payment Information']],
      [[38, 'Previous Balance'], [236, '$100.00'], [288, 'New Balance'], [378, 'Minimum Payment']],
      [[38, 'Payments and Credits'], [222, '-'], [228, '$112.50'], [288, '$1,290.74'], [378, '$1.00']],
      [[38, 'Transactions'], [219, '+ $1,303.24'], [288, 'For online and phone payments']],
      [[38, 'Cash Advances'], [239, '+ $0.00']],
      [[38, 'Fees Charged'], [239, '+ $0.00']],
      [[38, 'Interest Charged'], [239, '+ $0.00'], [288, 'date, you may have to pay a late fee of up to $41.00.']],
      [[38, 'New Balance:'], [235, '$1,290.74']],
      [[32, 'SAMPLE PERSON']],
      [[356, 'Capital One']],
    ]),
    ...rows(3, [
      [[115, 'Discover it Card ending in 4242']],
      [[115, 'OPEN TO CLOSE DATE: 12/08/2026 - 01/08/2027']],
      [[42, 'Transactions'], [418, 'Rewards Summary']],
      [[414, 'PREVIOUS BALANCE'], [564, '$9.00']],
      [[38, 'SAMPLE PERSON #4242: PAYMENTS AND CREDITS']],
      [[38, 'TRANS.']],
      [[38, 'DATE'], [74, 'PAYMENTS AND CREDITS'], [371, 'AMOUNT']],
      [[38, '12/20'], [74, 'CAPITAL ONE MOBILE PYMT'], [353, '- $100.00']],
      [[418, '5% Cashback Bonus']],
      [[38, '12/22'], [74, 'CORNER BOOKS RETURN ANYTOWN VA'], [353, '- $12.50']],
      [[38, 'SAMPLE PERSON #4242: PURCHASES']],
      [[38, 'TRANS.']],
      [[38, 'DATE'], [74, 'PURCHASES'], [371, 'AMOUNT']],
      [[38, '12/07'], [74, 'GREEN GROCER 0745 ANYTOWN VA'], [373, '$20.00']],
      [[38, '12/16'], [74, 'DOLAN UYGH FAIRFAX VA'], [373, '$22.99']],
      [[38, '12/17'], [74, 'TARGET T-1341 FAIRFAX VA'], [373, '$18.65']],
      [[38, '12/17'], [74, 'TARGET T-1341 FAIRFAX VA'], [373, '$18.65']],
      [[38, '12/18'], [74, 'AMAZON MKTPL*AB12CD3EF AMZN.COM/BILL'], [373, '$1,200.00']],
      [[74, 'WA']],
      [[38, '12/31'], [74, 'TST* CORNER CAFE ANYTOWN VA'], [378, '$9.95']],
    ]),
    ...rows(4, [
      [[36, 'Transactions continued']],
      [[36, 'TRANS.']],
      [[36, 'DATE'], [72, 'PURCHASES'], [369, 'AMOUNT']],
      [[36, '01/02'], [72, 'SQ *NEW YEAR NOODLES ANYTOWN VA'], [371, '$13.00']],
      [[40, 'Fees and Interest Charged']],
      [[36, 'TOTAL FEES FOR THIS PERIOD'], [376, '$0.00']],
      [[36, 'TOTAL INTEREST FOR THIS PERIOD'], [376, '$0.00']],
      [[36, 'Interest Charge Calculation']],
      [[36, '01/05'], [72, 'NOT A TRANSACTION'], [371, '$99.00']],
    ]),
  ];
}

export function chaseRows(): PdfRow[] {
  return [
    ...rows(1, [
      [[36, 'JPMorgan Chase Bank, N.A.']],
      [[36, 'SAMPLE PERSON']],
      [[355, 'December 17, 2026 through January 15, 2027']],
      [[360, 'Account Number:'], [434, '000000123459876']],
    ]),
    ...rows(2, [
      [[355, 'December 17, 2026 through January 15, 2027']],
      [[360, 'Account Number:'], [434, '000000123459876']],
      [[32, '*start*summary']],
      [[202, 'Chase Total Checking']],
      [[38, 'CHECKING SUMMARY']],
      [[37, 'Beginning Balance'], [334, '$1,000.00']],
      [[37, 'Ending Balance'], [342, '$1,373.52']],
      [[32, '*end*summary']],
      [[29, '*start*transactiondetail']],
      [[34, 'TRANSACTION DETAIL']],
      [[36, 'DATE'], [78, 'DESCRIPTION'], [430, 'AMOUNT'], [498, 'BALANCE']],
      [[85, 'Beginning Balance'], [492, '$1,000.00']],
      [[34, '12/17'], [78, 'Card Purchase'], [168, '12/16 Prime Video *Ab12Cd3Ef 888-802-3080 WA Card'], [440, '-4.99'], [505, '995.01']],
      [[78, '1111']],
      [[34, '12/18'], [78, 'Zelle Payment To Sam 31847110291'], [422, '-300.00'], [505, '695.01']],
      [[34, '12/20'], [78, 'City Power'], [153, 'Billpay'], [232, 'PPD ID: 0000000160'], [435, '-57.85'], [505, '637.16']],
      [[34, '12/22'], [78, 'Capital One'], [140, 'Mobile Pymt'], [200, '310007959052'], [271, 'Web ID: 4530162882'], [430, '-100.00'], [505, '537.16']],
      [[34, '12/31'], [78, 'Payroll Acme Corp PPD ID: 1234567890'], [433, '900.00'], [497, '1,437.16']],
      [[34, '01/02'], [78, 'Recurring Card Purchase 12/31 Gym Club 800-555-0100 TX'], [435, '-45.00'], [497, '1,392.16']],
      [[78, 'Card 1111']],
      [[34, '01/04'], [78, 'Card Purchase'], [168, '01/03 Corner Cafe Anytown VA Card 1111'], [435, '-18.65'], [497, '1,373.51']],
      [[34, '01/15'], [78, 'Interest Payment'], [443, '0.01'], [497, '1,373.52']],
      [[85, 'Ending Balance'], [500, '$1,373.52']],
      [[29, '*end*transaction detail']],
      [[33, 'IN CASE OF ERRORS OR QUESTIONS ABOUT YOUR ELECTRONIC FUNDS TRANSFERS:']],
    ]),
  ];
}
