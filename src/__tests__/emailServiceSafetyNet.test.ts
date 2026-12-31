import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSendResendEmail, mockRecordEmailLog, mockInsertedRows, mockGetSupabaseService } =
  vi.hoisted(() => {
    const mockInsertedRows: any[] = [];
    const mockSendResendEmail = vi.fn().mockResolvedValue({
      data: { id: 're_test_123' },
      error: null,
    });
    const mockRecordEmailLog = vi.fn();

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === 'email_dispatch_logs') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                }),
              }),
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({
                  data: mockInsertedRows.map((r, i) => ({
                    id: `uuid-${i}`,
                    ...r,
                    created_at: new Date().toISOString(),
                  })),
                  error: null,
                }),
              }),
            }),
            insert: vi.fn(async (rows: any[]) => {
              mockInsertedRows.push(...rows);
              return { error: null, data: rows };
            }),
          };
        }
        return {};
      }),
    };

    return {
      mockSendResendEmail,
      mockRecordEmailLog,
      mockInsertedRows,
      mockGetSupabaseService: vi.fn(() => mockSupabase),
    };
  });

vi.mock('../../server/lib/clients', () => ({
  sendResendEmail: mockSendResendEmail,
  recordEmailLog: mockRecordEmailLog,
  emailLogs: [],
  getNexusEmailWrapper: (body: string, preheader: string) => `<!-- ${preheader} -->${body}`,
}));

vi.mock('../../server/lib/supabaseAdmin', () => ({
  getSupabaseService: mockGetSupabaseService,
}));

import {
  sendOrderReceiptEmail,
  sendTicketConfirmationEmail,
  sendShowRsvpConfirmationEmail,
  sendRefundConfirmationEmail,
  sendBandClaimEmail,
  fetchPersistentEmailLogs,
  isValidEmail,
} from '../../server/services/emailService';

describe('Transactional Email Service Safety Net', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertedRows.length = 0;
  });

  it('validates email addresses strictly', () => {
    expect(isValidEmail('fan@thenexuscoreapp.com')).toBe(true);
    expect(isValidEmail('bad-email')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });

  it('sends HTML-escaped order receipts, persists dispatch logs, and skips duplicate idempotency keys', async () => {
    const first = await sendOrderReceiptEmail({
      to: 'buyer@example.com',
      orderId: 'ord_unique_1001',
      orderType: 'merch',
      amountCents: 3500,
      currency: 'usd',
      buyerName: '<script>alert(1)</script>',
      items: [{ name: 'Brutal Tee <L>', quantity: 1, priceCents: 3500 }],
      shippingAddress: { line1: '666 Main St', city: 'Chicago', state: 'IL', postal_code: '60601' },
    });

    expect(first.status).toBe('SUCCESS');
    expect(mockSendResendEmail).toHaveBeenCalledTimes(1);
    const sent = mockSendResendEmail.mock.calls[0][0];
    expect(sent.to).toBe('buyer@example.com');
    expect(sent.from).toContain('orders@thenexuscoreapp.com');
    expect(sent.html).not.toContain('<script>alert(1)</script>');
    expect(sent.html).toContain('&lt;script&gt;');
    expect(mockInsertedRows.length).toBe(1);
    expect(mockInsertedRows[0].template_type).toBe('order_receipt');
    expect(mockInsertedRows[0].idempotency_key).toBe('order_receipt:ord_unique_1001');

    // Duplicate retry should be skipped by idempotency guard
    const second = await sendOrderReceiptEmail({
      to: 'buyer@example.com',
      orderId: 'ord_unique_1001',
      amountCents: 3500,
    });
    expect(second.status).toBe('SKIPPED');
    expect(mockSendResendEmail).toHaveBeenCalledTimes(1);
  });

  it('dispatches ticket confirmation, RSVP confirmation, refund, and band claim emails', async () => {
    const ticket = await sendTicketConfirmationEmail({
      to: 'mosher@example.com',
      showTitle: 'Apex Brutality Fest',
      showDate: '2026-12-31',
      venueName: 'Subterranean',
      city: 'Chicago',
      tierName: 'GA',
      quantity: 2,
      orderId: 'ord_tkt_900',
      amountCents: 5000,
    });
    expect(ticket.status).toBe('SUCCESS');

    const rsvp = await sendShowRsvpConfirmationEmail({
      to: 'mosher@example.com',
      showId: 'show_900',
      showTitle: 'Apex Brutality Fest',
    });
    expect(rsvp.status).toBe('SUCCESS');

    const refund = await sendRefundConfirmationEmail({
      to: 'mosher@example.com',
      chargeId: 'ch_900',
      amountCents: 2500,
      orderId: 'ord_tkt_900',
    });
    expect(refund.status).toBe('SUCCESS');

    const claim = await sendBandClaimEmail({
      event: 'approved',
      to: 'band@example.com',
      bandName: 'Virulent Excision',
      claimId: 'claim_900',
    });
    expect(claim.status).toBe('SUCCESS');

    expect(mockInsertedRows).toHaveLength(4);
    const logs = await fetchPersistentEmailLogs(20);
    expect(logs).toHaveLength(4);
  });
});
