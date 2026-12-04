import type { PdfDef } from '../../scripts/pdf.ts';

const POLICY = 'TW-4471902';
const ADDRESS = 'Unit 9, 14 Alder Street, Northbank NSW';

function offer(
  file: string,
  year: number,
  premium: string,
  previous: string,
  breakdown: [string, string][],
): PdfDef {
  return {
    file,
    kind: 'text',
    title: 'Renewal offer',
    pages: [
      {
        heading: 'Contents insurance renewal offer',
        rows: [
          ['Policyholder', 'Robin Ellery'],
          ['Policy number', POLICY],
          ['Insured address', ADDRESS],
          ['Renewal date', `27 March ${year}`],
          ['Contents sum insured', '$62,000'],
          ['Basic excess', '$600'],
          ...breakdown,
          ['Annual premium', premium],
        ],
        body: [
          `We will renew this policy automatically on 27 March ${year} and charge ${premium} to your Visa card ending 4417.`,
          'If you do not want to renew, tell us before that date.',
        ],
      },
      {
        heading: 'Comparing your premium',
        rows: [
          ['Previous premium', previous],
          ['New premium', premium],
        ],
        body: [
          'The previous premium is the price of your cover last term, before any one-off discounts.',
          'Your declarations: no claims in the last five years. No business is run from the insured address.',
        ],
      },
    ],
  };
}

function information(file: string): PdfDef {
  return {
    file,
    kind: 'text',
    title: 'Premium information',
    pages: [
      {
        heading: 'Premium information sheet',
        rows: [['Policy number', POLICY]],
        body: [
          'Your premium can change each year, even if your circumstances have not.',
          'It depends on your address, the building, your sum insured, your excess, your claims and the cost of claims we expect to pay.',
          'Paying by instalments may cost more than paying once a year.',
        ],
      },
    ],
  };
}

const booklet = (file: string, heading: string, body: string[]): PdfDef => ({
  file,
  kind: 'text',
  title: heading,
  pages: [{ heading, rows: [], body }],
});

export const insurancePdfs: PdfDef[] = [
  offer('tallowwood-2025-renewal-offer.pdf', 2025, '$412.60', '$389.00', [
    ['Price before discount', '$431.90'],
    ['One-off online discount', '-$19.30'],
  ]),
  offer('tallowwood-2026-renewal-offer.pdf', 2026, '$495.10', '$431.90', []),
  information('tallowwood-2025-premium-information.pdf'),
  information('tallowwood-2026-premium-information.pdf'),
  booklet(
    'tallowwood-product-disclosure.pdf',
    'Home and contents product disclosure statement',
    [
      'This booklet explains what is covered, what is not, and how to make a claim.',
      'We cover loss or damage to your contents caused by fire, storm, theft, escape of liquid and the other events listed here.',
      'We do not cover wear and tear, or loss while the home is unoccupied for more than 60 days.',
    ],
  ),
  booklet(
    'tallowwood-financial-services-guide.pdf',
    'Financial services guide',
    [
      'Tallowwood Insurance is paid by the premiums of its customers. Our staff receive a salary and may receive bonuses.',
      'If you have a complaint, contact us first.',
    ],
  ),
  booklet('tallowwood-key-facts.pdf', 'Contents key facts sheet', [
    'Fire and explosion: yes. Flood: yes. Storm: yes. Accidental breakage: optional. Theft and burglary: yes.',
    'This sheet sets out some of what is covered. Read the product disclosure statement for the full terms.',
  ]),
];
