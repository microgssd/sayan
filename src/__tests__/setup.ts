import { vi } from 'vitest';

// Mock environment variables for tests
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
process.env.RAZORPAY_KEY_SECRET = 'test_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret';
process.env.AUTH_SECRET = 'test_auth_secret_at_least_32_characters_long';
process.env.CONTACT_FROM_NAME = 'Test';
process.env.NEXT_PUBLIC_SITE_URL = 'http://localhost:3000';

// Mock Razorpay functions
vi.mock('../lib/razorpay', () => ({
  razorpayReady: () => true,
  razorpayKeyId: () => 'rzp_test_key',
  fetchPayment: vi.fn(),
  fetchOrder: vi.fn(),
  createOrder: vi.fn(),
  createPlan: vi.fn(),
  fetchPlan: vi.fn(),
  createSubscription: vi.fn(),
  fetchSubscription: vi.fn(),
  cancelSubscription: vi.fn(),
  verifyWebhook: vi.fn(() => true),
  parseWebhook: vi.fn(),
  mapStatus: vi.fn(),
  describeMethod: vi.fn(),
  minor: (n: number) => Math.round(n * 100),
  major: (n: number) => Math.round(n) / 100,
}));

// Mock Resend email
vi.mock('../lib/invoices', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    emailInvoice: vi.fn().mockResolvedValue(undefined),
    renderInvoicePdf: vi.fn().mockResolvedValue(new Uint8Array()),
  };
});

// Extend timeout for database operations
vi.setConfig({ testTimeout: 30000 });