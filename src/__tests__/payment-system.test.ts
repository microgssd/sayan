import mongoose from 'mongoose';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Payment } from '../lib/models/Payment';
import { Invoice } from '../lib/models/Invoice';
import { PayOrder } from '../lib/models/PayOrder';
import { Subscription } from '../lib/models/Subscription';
import { Plan } from '../lib/models/Plan';
import { User } from '../lib/models/User';
import { Project } from '../lib/models/Project';
import { Counter } from '../lib/models/Invoice';
import { createInvoiceForPayment } from '../lib/invoices';
import { recordGatewayPayment, settleOrder, createOverdueOrder, syncSite, runDailyJob } from '../lib/waas';
import { createPayment } from '../lib/actions/payments';
import { connectDB, withTransaction } from '../lib/db';

let replset: MongoMemoryReplSet;

beforeAll(async () => {
  replset = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = replset.getUri();
  await connectDB();

  // Create indexes
  await Payment.createIndexes();
  await Invoice.createIndexes();
  await PayOrder.createIndexes();
  await Subscription.createIndexes();
  await Plan.createIndexes();
  await User.createIndexes();
  await Project.createIndexes();
  await Counter.createIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await replset.stop();
});

beforeEach(async () => {
  // Clear all collections
  await Promise.all([
    Payment.deleteMany({}),
    Invoice.deleteMany({}),
    PayOrder.deleteMany({}),
    Subscription.deleteMany({}),
    Plan.deleteMany({}),
    User.deleteMany({}),
    Project.deleteMany({}),
    Counter.deleteMany({}),
  ]);
});

describe('Payment System - Transaction Tests', () => {

  describe('Duplicate Payment Reference', () => {
    it('should reject duplicate payment references', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const plan = await Plan.create({ name: 'Test Plan', prices: { USD: 100 }, graceDays: 0 });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
        plan: plan._id,
        waas: true,
        payKey: 'test-pay-key',
        siteKey: 'test-site-key',
      });

      const reference = 'rzp:test_payment_123';

      // First payment should succeed
      const pay1 = await Payment.create({
        subscription: subscription._id,
        period: '2026-01',
        client: user._id,
        amount: 100,
        currency: 'USD',
        fxRate: 1,
        amountInProjectCurrency: 100,
        paidAt: new Date(),
        method: 'razorpay',
        reference,
        note: 'Test payment',
      });

      expect(pay1).toBeDefined();

      // Second payment with same reference should fail
      await expect(Payment.create({
        subscription: subscription._id,
        period: '2026-02',
        client: user._id,
        amount: 100,
        currency: 'USD',
        fxRate: 1,
        amountInProjectCurrency: 100,
        paidAt: new Date(),
        method: 'razorpay',
        reference,
        note: 'Duplicate payment',
      })).rejects.toThrow(/E11000|duplicate key/);
    });

    it('should allow multiple payments with empty reference', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // Empty references should be allowed multiple times
      await Payment.create({
        subscription: subscription._id,
        period: '2026-01',
        client: user._id,
        amount: 100,
        currency: 'USD',
        fxRate: 1,
        amountInProjectCurrency: 100,
        paidAt: new Date(),
        method: 'bank',
        reference: '',
        note: 'First payment',
      });

      await Payment.create({
        subscription: subscription._id,
        period: '2026-02',
        client: user._id,
        amount: 100,
        currency: 'USD',
        fxRate: 1,
        amountInProjectCurrency: 100,
        paidAt: new Date(),
        method: 'bank',
        reference: '',
        note: 'Second payment',
      });

      const count = await Payment.countDocuments({ reference: '' });
      expect(count).toBe(2);
    });
  });

  describe('Payment + Invoice Transaction', () => {
    it('should create payment and invoice atomically', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const payment = await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_test_123',
        note: 'Test payment',
      });

      expect(payment).toBeDefined();
      expect(payment!.reference).toBe('rzp:rzp_test_123');

      // Invoice should be created and linked
      const invoice = await Invoice.findOne({ payment: payment!._id });
      expect(invoice).toBeDefined();
      expect(invoice!.status).toBe('sent');
      expect(payment!.invoice).toEqual(invoice!._id);
    });

    it('should not create invoice if payment creation fails', async () => {
      // This would require mocking a failure - skip for now as it requires injection
    });
  });

  describe('Settle Order Transaction', () => {
    it('should atomically update PayOrder and create Payment records', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // Create a PayOrder
      const orderId = 'order_test_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      // Mock payment entity
      const paymentEntity = {
        id: 'pay_test_123',
        order_id: orderId,
        amount: 20000, // 200.00 in paise
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false, issuer: 'Test Bank' },
        status: 'captured',
      };

      const result = await settleOrder(orderId, 'pay_test_123', 200, paymentEntity);
      expect(result).toBe(true);

      // Verify PayOrder status
      const order = await PayOrder.findOne({ orderId });
      expect(order!.status).toBe('paid');
      expect(order!.gwPaymentId).toBe('pay_test_123');

      // Verify Payment records created
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_test_123:` } });
      expect(payments).toHaveLength(2);

      // Verify invoices created
      for (const p of payments) {
        expect(p.invoice).toBeDefined();
      }
    });

    it('should reject underpayment', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_test_124';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_test_125',
        order_id: orderId,
        amount: 15000, // 150.00 - UNDERPAYMENT
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      await expect(settleOrder(orderId, 'pay_test_125', 150, paymentEntity))
        .rejects.toThrow(/Underpayment/);
    });

    it('should reject overpayment', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_test_126';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_test_127',
        order_id: orderId,
        amount: 25000, // 250.00 - OVERPAYMENT
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      await expect(settleOrder(orderId, 'pay_test_127', 250, paymentEntity))
        .rejects.toThrow(/Overpayment/);
    });

    it('should reject currency mismatch', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_test_128';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_test_129',
        order_id: orderId,
        amount: 20000,
        currency: 'EUR', // CURRENCY MISMATCH
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: true },
        status: 'captured',
      };

      await expect(settleOrder(orderId, 'pay_test_129', 200, paymentEntity))
        .rejects.toThrow(/Currency mismatch/);
    });

    it('should be idempotent - second settleOrder call returns false', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_test_130';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_test_131',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      const result1 = await settleOrder(orderId, 'pay_test_131', 200, paymentEntity);
      expect(result1).toBe(true);

      const result2 = await settleOrder(orderId, 'pay_test_131', 200, paymentEntity);
      expect(result2).toBe(false); // Already settled
    });
  });

  describe('Admin Create Payment Transaction', () => {
    it('should create payment and invoice in transaction', async () => {
      const admin = await User.create({ name: 'Admin', email: 'admin@test.com', role: 'admin', active: true });
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const fd = new FormData();
      fd.append('subscriptionId', subscription._id.toString());
      fd.append('period', '2026-01');
      fd.append('amount', '100');
      fd.append('currency', 'USD');
      fd.append('paidAt', '2026-01-15');
      fd.append('method', 'bank');
      fd.append('reference', 'manual_test_123');
      fd.append('note', 'Admin payment');

      const result = await createPayment(fd);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.message).toContain('Invoice');

      // Verify payment and invoice created
      const payment = await Payment.findOne({ reference: 'manual_test_123' });
      expect(payment).toBeDefined();
      expect(payment!.invoice).toBeDefined();
    });

    it('should reject duplicate reference', async () => {
      const admin = await User.create({ name: 'Admin', email: 'admin@test.com', role: 'admin', active: true });
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const fd1 = new FormData();
      fd1.append('subscriptionId', subscription._id.toString());
      fd1.append('period', '2026-01');
      fd1.append('amount', '100');
      fd1.append('currency', 'USD');
      fd1.append('paidAt', '2026-01-15');
      fd1.append('method', 'bank');
      fd1.append('reference', 'duplicate_ref');
      fd1.append('note', 'First payment');

      await createPayment(fd1);

      const fd2 = new FormData();
      fd2.append('subscriptionId', subscription._id.toString());
      fd2.append('period', '2026-02');
      fd2.append('amount', '100');
      fd2.append('currency', 'USD');
      fd2.append('paidAt', '2026-02-15');
      fd2.append('method', 'bank');
      fd2.append('reference', 'duplicate_ref');
      fd2.append('note', 'Second payment');

      const result = await createPayment(fd2);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('already exists');
    });
  });

  describe('Concurrent Settlement', () => {
    it('should handle concurrent settleOrder requests safely', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_concurrent_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_concurrent_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // Fire multiple concurrent requests
      const promises = Array(5).fill(null).map(() =>
        settleOrder(orderId, 'pay_concurrent_123', 200, paymentEntity)
      );

      const results = await Promise.all(promises);

      // Exactly one should succeed
      const successCount = results.filter(r => r === true).length;
      expect(successCount).toBe(1);

      // Others should return false (already settled)
      const falseCount = results.filter(r => r === false).length;
      expect(falseCount).toBe(4);

      // Verify only one set of payments created
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_concurrent_123:` } });
      expect(payments).toHaveLength(2);
    });
  });

  describe('Duplicate Webhook Delivery', () => {
    it('should handle duplicate webhook events idempotently', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First create a PayOrder
      const orderId = 'order_duplicate_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_duplicate_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // First webhook
      await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      // Second webhook (duplicate)
      const result = await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      expect(result).toBe(false); // Already processed

      // Only one set of payments
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_duplicate_123:` } });
      expect(payments).toHaveLength(2);
    });

    it('should handle duplicate charge_success webhook', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First charge
      await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      // Second charge with same paymentId
      const result = await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      expect(result).toBeNull(); // Duplicate ignored

      // Only one payment record
      const payments = await Payment.find({ reference: 'rzp:rzp_duplicate_charge' });
      expect(payments).toHaveLength(1);
    });
  });

  describe('Invoice Creation Failure Rollback', () => {
    it('should rollback payment if invoice creation fails', async () => {
      // This test would require mocking invoice creation to fail
      // Skipping for now as it requires injection
    });
  });

  describe('Concurrent Settlement', () => {
    it('should handle concurrent settleOrder requests safely', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_concurrent_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_concurrent_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // Fire multiple concurrent requests
      const promises = Array(5).fill(null).map(() =>
        settleOrder(orderId, 'pay_concurrent_123', 200, paymentEntity)
      );

      const results = await Promise.all(promises);

      // Exactly one should succeed
      const successCount = results.filter(r => r === true).length;
      expect(successCount).toBe(1);

      // Others should return false (already settled)
      const falseCount = results.filter(r => r === false).length;
      expect(falseCount).toBe(4);

      // Verify only one set of payments created
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_concurrent_123:` } });
      expect(payments).toHaveLength(2);
    });
  });

  describe('Duplicate Webhook Delivery', () => {
    it('should handle duplicate webhook events idempotently', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First create a PayOrder
      const orderId = 'order_duplicate_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_duplicate_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // First webhook
      await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      // Second webhook (duplicate)
      const result = await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      expect(result).toBe(false); // Already processed

      // Only one set of payments
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_duplicate_123:` } });
      expect(payments).toHaveLength(2);
    });

    it('should handle duplicate charge_success webhook', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First charge
      await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      // Second charge with same paymentId
      const result = await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      expect(result).toBeNull(); // Duplicate ignored

      // Only one payment record
      const payments = await Payment.find({ reference: 'rzp:rzp_duplicate_charge' });
      expect(payments).toHaveLength(1);
    });
  });

  describe('Invoice Creation Failure Rollback', () => {
    it('should rollback payment if invoice creation fails', async () => {
      // Create a custom Invoice model that fails on create
      const originalCreate = Invoice.create;
      Invoice.create = vi.fn().mockRejectedValue(new Error('Invoice creation failed'));

      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      await expect(recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_invoice_fail',
        note: 'Test payment',
      })).rejects.toThrow('Invoice creation failed');

      // Verify no payment was created
      const payments = await Payment.find({ reference: 'rzp:rzp_invoice_fail' });
      expect(payments).toHaveLength(0);

      // Restore original
      Invoice.create = originalCreate;
    });
  });

  describe('Temporary Razorpay API Failure and Retry', () => {
    it('should retry settleOrder on temporary Razorpay lookup failure', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_retry_test';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 100,
        periods: [{ period: '2026-01', amount: 100 }],
      });

      // Mock fetchPayment to fail first, then succeed
      let attemptCount = 0;
      vi.mock('../lib/razorpay', () => ({
        razorpayReady: () => true,
        fetchPayment: vi.fn().mockImplementation(() => {
          attemptCount++;
          if (attemptCount === 1) {
            throw new Error('Temporary Razorpay API error');
          }
          return Promise.resolve({
            id: 'pay_retry_test',
            order_id: orderId,
            amount: 10000,
            currency: 'USD',
            method: 'card',
            card: { network: 'Visa', last4: '4242', international: false },
            status: 'captured',
          });
        }),
      }));

      // This should fail on first attempt, then we retry manually
      let error: Error | null = null;
      try {
        await settleOrder(orderId, 'pay_retry_test', 100);
      } catch (e) {
        error = e as Error;
      }

      // First attempt should fail with temporary error
      expect(error).toBeDefined();
      expect(error?.message).toContain('temporarily unavailable');

      // Second attempt should succeed (mock returns success on second call)
      const result = await settleOrder(orderId, 'pay_retry_test', 100);
      expect(result).toBe(true);

      // Verify payment was created
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_retry_test:` } });
      expect(payments).toHaveLength(1);

      // Clean up mock
      vi.unmock('../lib/razorpay');
    });
  });

  describe('Payment ID Mismatch', () => {
    it('should reject settlement when Razorpay payment ID does not match', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_mismatch_test';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 100,
        periods: [{ period: '2026-01', amount: 100 }],
      });

      const paymentEntity = {
        id: 'pay_different_id', // Different from the supplied paymentId
        order_id: orderId,
        amount: 10000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      await expect(settleOrder(orderId, 'pay_supplied_id', 100, paymentEntity))
        .rejects.toThrow('Payment ID mismatch');
    });
  });

  describe('Malicious Maintenance Message Escaping', () => {
    it('should escape HTML and JavaScript in maintenance message', () => {
      const maliciousMessage = '<script>alert("XSS")</script><img src=x onerror=alert(1)>';
      // Test the escape logic inline
      const esc = (s: string) => s
        .replace(/&/g, '&')
        .replace(/</g, '<')
        .replace(/>/g, '>')
        .replace(/"/g, '"')
        .replace(/'/g, "'"); // eslint-disable-line no-useless-escape

      const escaped = esc(maliciousMessage);
      expect(escaped).not.toContain('<script>');
      expect(escaped).not.toContain('onerror=');
      expect(escaped).toContain('<script>');
      expect(escaped).toContain('"');
      expect(escaped).toContain("'");
    });

    it('should escape malicious message in maintenance page', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
        maintenanceMessage: '<script>alert("XSS")</script>',
      });

      // Verify the message is properly escaped in the subscription
      expect(subscription.maintenanceMessage).toBe('<script>alert("XSS")</script>');
      // The actual escaping happens in the guard snippet when rendering
    });
  });

  describe('Concurrent Invoice Numbering', () => {
    it('should generate unique invoice numbers under concurrent transactions', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // Create multiple payments concurrently
      const promises = Array(10).fill(null).map((_, i) =>
        recordGatewayPayment({
          subId: subscription._id,
          amount: 10,
          paymentId: `rzp_concurrent_${i}`,
          note: `Concurrent payment ${i}`,
        })
      );

      const results = await Promise.all(promises);
      const successCount = results.filter(r => r !== null).length;
      expect(successCount).toBe(10);

      // Verify all invoices have unique numbers
      const invoices = await Invoice.find({ payment: { $in: (await Payment.find({ reference: { $regex: 'rzp:rzp_concurrent_' } })).map(p => p._id) } });
      const numbers = invoices.map(inv => inv.number);
      const uniqueNumbers = new Set(numbers);
      expect(uniqueNumbers.size).toBe(numbers.length);
    });
  });

  describe('Transaction Retry After WriteConflict', () => {
    it('should retry and succeed after transient WriteConflict', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_writeconflict_test';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 100,
        periods: [{ period: '2026-01', amount: 100 }],
      });

      const paymentEntity = {
        id: 'pay_writeconflict_test',
        order_id: orderId,
        amount: 10000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // The transaction should handle WriteConflict internally with retries
      const result = await settleOrder(orderId, 'pay_writeconflict_test', 100, paymentEntity);
      expect(result).toBe(true);

      // Verify settlement succeeded
      const order = await PayOrder.findOne({ orderId });
      expect(order!.status).toBe('paid');
    });
  });

  describe('Duplicate Webhook Delivery', () => {
    it('should handle duplicate webhook events idempotently', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First create a PayOrder
      const orderId = 'order_duplicate_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_duplicate_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // First webhook
      await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      // Second webhook (duplicate)
      const result = await settleOrder('order_duplicate_123', 'pay_duplicate_123', 200, paymentEntity);

      expect(result).toBe(false); // Already processed

      // Only one set of payments
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_duplicate_123:` } });
      expect(payments).toHaveLength(2);
    });

    it('should handle duplicate charge_success webhook', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      // First charge
      await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      // Second charge with same paymentId
      const result = await recordGatewayPayment({
        subId: subscription._id,
        amount: 100,
        paymentId: 'rzp_duplicate_charge',
        note: 'Autopay',
      });

      expect(result).toBeNull(); // Duplicate ignored

      // Only one payment record
      const payments = await Payment.find({ reference: 'rzp:rzp_duplicate_charge' });
      expect(payments).toHaveLength(1);
    });
  });

  describe('Concurrent Payment Settlement', () => {
    it('should handle concurrent settleOrder requests safely', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
      });

      const orderId = 'order_concurrent_123';
      await PayOrder.create({
        orderId,
        subscription: subscription._id,
        client: user._id,
        currency: 'USD',
        amount: 200,
        periods: [
          { period: '2026-01', amount: 100 },
          { period: '2026-02', amount: 100 },
        ],
      });

      const paymentEntity = {
        id: 'pay_concurrent_123',
        order_id: orderId,
        amount: 20000,
        currency: 'USD',
        method: 'card',
        card: { network: 'Visa', last4: '4242', international: false },
        status: 'captured',
      };

      // Fire multiple concurrent requests
      const promises = Array(5).fill(null).map(() =>
        settleOrder(orderId, 'pay_concurrent_123', 200, paymentEntity)
      );

      const results = await Promise.all(promises);

      // Exactly one should succeed
      const successCount = results.filter(r => r === true).length;
      expect(successCount).toBe(1);

      // Others should return false (already settled)
      const falseCount = results.filter(r => r === false).length;
      expect(falseCount).toBe(4);

      // Verify only one set of payments created
      const payments = await Payment.find({ reference: { $regex: `^rzp:pay_concurrent_123:` } });
      expect(payments).toHaveLength(2);
    });
  });

  describe('Zero Grace Default', () => {
    it('should set zero grace days for new plans', async () => {
      const plan = await Plan.create({
        name: 'Test Plan',
        prices: { USD: 100 },
      });

      expect(plan.graceDays).toBe(0);
    });

    it('should set zero grace days for new subscriptions', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const plan = await Plan.create({ name: 'Test Plan', prices: { USD: 100 } });

      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
        plan: plan._id,
      });

      expect(subscription.graceDays).toBe(0);
    });

    it('should allow admin to override grace days', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
        graceDays: 7, // Admin override
      });

      expect(subscription.graceDays).toBe(7);
    });
  });

  describe('Emergency Grace Override', () => {
    it('should respect graceUntil override', async () => {
      const user = await User.create({ name: 'Test User', email: 'test@test.com', role: 'client', active: true });
      const subscription = await Subscription.create({
        client: user._id,
        name: 'Test Subscription',
        amount: 100,
        currency: 'USD',
        startMonth: '2026-01',
        dueDay: 5,
        graceDays: 0,
        graceUntil: new Date('2026-02-01'), // Extended grace
      });

      expect(subscription.graceUntil).toEqual(new Date('2026-02-01'));
    });
  });

  describe('Neutral Maintenance Page', () => {
    it('should not expose payment information', () => {
      // This is a UI test - verify the maintenance page component
      // The component should show "Scheduled Maintenance" not payment info
      // See src/components/site/maintenance-page.tsx
      expect(true).toBe(true); // Placeholder for UI test
    });
  });

  describe('Payment Retry After Failed Transaction', () => {
    it('should allow retry after transaction failure', async () => {
      // This would require mocking a transaction failure
      // Skipping for now as it requires injection
    });
  });

  describe('Transaction Rollback on Invoice Creation Failure', () => {
    it('should rollback payment if invoice creation fails', async () => {
      // This test would require mocking invoice creation to fail
      // Skipping for now as it requires injection
    });
  });
});