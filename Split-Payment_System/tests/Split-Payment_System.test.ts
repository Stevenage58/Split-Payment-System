import { describe, it, expect, beforeEach } from 'vitest';

// Mock contract interface for testing
class SplitPaymentContract {
  constructor() {
    this.nextSplitId = 1;
    this.paymentSplits = new Map();
    this.userSplits = new Map();
  }

  createSplit(name, recipients, percentages, sender) {
    // Validate percentages sum to 100
    const totalPercentage = percentages.reduce((sum, p) => sum + p, 0);
    if (totalPercentage !== 100) {
      throw new Error('Percentages must sum to 100');
    }

    // Validate lists have same length
    if (recipients.length !== percentages.length) {
      throw new Error('Recipients and percentages must have same length');
    }

    const splitId = this.nextSplitId++;
    const splitData = {
      creator: sender,
      recipients,
      percentages,
      totalReceived: 0,
      isActive: true,
      name
    };

    this.paymentSplits.set(splitId, splitData);
    
    // Update user splits
    const userSplits = this.userSplits.get(sender) || [];
    userSplits.push(splitId);
    this.userSplits.set(sender, userSplits);

    return { ok: splitId };
  }

  sendToSplit(splitId, amount, sender) {
    const split = this.paymentSplits.get(splitId);
    if (!split) {
      throw new Error('Split not found');
    }

    if (!split.isActive) {
      throw new Error('Split not active');
    }

    if (amount <= 0) {
      throw new Error('Invalid amount');
    }

    // Simulate distribution
    const distributions = split.recipients.map((recipient, index) => {
      const share = Math.floor((amount * split.percentages[index]) / 100);
      return { recipient, share };
    });

    // Update total received
    split.totalReceived += amount;
    this.paymentSplits.set(splitId, split);

    return { ok: true, distributions };
  }

  getSplit(splitId) {
    return this.paymentSplits.get(splitId) || null;
  }

  getUserSplits(user) {
    return this.userSplits.get(user) || [];
  }

  deactivateSplit(splitId, sender) {
    const split = this.paymentSplits.get(splitId);
    if (!split) {
      throw new Error('Split not found');
    }

    if (split.creator !== sender) {
      throw new Error('Unauthorized');
    }

    split.isActive = false;
    this.paymentSplits.set(splitId, split);
    return { ok: true };
  }
}

describe('Split Payment System', () => {
  let contract;
  const alice = 'ST1ALICE';
  const bob = 'ST1BOB';
  const charlie = 'ST1CHARLIE';
  const dave = 'ST1DAVE';

  beforeEach(() => {
    contract = new SplitPaymentContract();
  });

  describe('Create Split', () => {
    it('should create a valid payment split', () => {
      const result = contract.createSplit(
        'Team Split',
        [alice, bob, charlie],
        [40, 35, 25],
        dave
      );

      expect(result.ok).toBe(1);
      
      const split = contract.getSplit(1);
      expect(split).toBeDefined();
      expect(split.name).toBe('Team Split');
      expect(split.creator).toBe(dave);
      expect(split.recipients).toEqual([alice, bob, charlie]);
      expect(split.percentages).toEqual([40, 35, 25]);
      expect(split.isActive).toBe(true);
      expect(split.totalReceived).toBe(0);
    });

    it('should reject splits with invalid percentages', () => {
      expect(() => {
        contract.createSplit(
          'Invalid Split',
          [alice, bob],
          [40, 30], // Only sums to 70
          dave
        );
      }).toThrow('Percentages must sum to 100');
    });

    it('should reject mismatched recipients and percentages', () => {
      expect(() => {
        contract.createSplit(
          'Mismatched Split',
          [alice, bob, charlie],
          [50, 50], // Only 2 percentages for 3 recipients
          dave
        );
      }).toThrow('Recipients and percentages must have same length');
    });
  });

  describe('Send to Split', () => {
    beforeEach(() => {
      contract.createSplit(
        'Test Split',
        [alice, bob, charlie],
        [50, 30, 20],
        dave
      );
    });

    it('should distribute payment correctly', () => {
      const result = contract.sendToSplit(1, 1000, 'ST1SENDER');
      
      expect(result.ok).toBe(true);
      expect(result.distributions).toEqual([
        { recipient: alice, share: 500 },
        { recipient: bob, share: 300 },
        { recipient: charlie, share: 200 }
      ]);

      const split = contract.getSplit(1);
      expect(split.totalReceived).toBe(1000);
    });

    it('should reject payment to non-existent split', () => {
      expect(() => {
        contract.sendToSplit(999, 100, 'ST1SENDER');
      }).toThrow('Split not found');
    });

    it('should reject zero or negative amounts', () => {
      expect(() => {
        contract.sendToSplit(1, 0, 'ST1SENDER');
      }).toThrow('Invalid amount');

      expect(() => {
        contract.sendToSplit(1, -100, 'ST1SENDER');
      }).toThrow('Invalid amount');
    });
  });

  describe('Split Management', () => {
    beforeEach(() => {
      contract.createSplit(
        'Management Test',
        [alice, bob],
        [60, 40],
        dave
      );
    });

    it('should allow creator to deactivate split', () => {
      const result = contract.deactivateSplit(1, dave);
      expect(result.ok).toBe(true);

      const split = contract.getSplit(1);
      expect(split.isActive).toBe(false);
    });

    it('should reject deactivation by non-creator', () => {
      expect(() => {
        contract.deactivateSplit(1, alice);
      }).toThrow('Unauthorized');
    });

    it('should reject payment to deactivated split', () => {
      contract.deactivateSplit(1, dave);
      
      expect(() => {
        contract.sendToSplit(1, 100, 'ST1SENDER');
      }).toThrow('Split not active');
    });
  });

  describe('User Splits Tracking', () => {
    it('should track user created splits', () => {
      contract.createSplit('Split 1', [alice], [100], dave);
      contract.createSplit('Split 2', [bob], [100], dave);
      contract.createSplit('Split 3', [charlie], [100], alice);

      const daveSplits = contract.getUserSplits(dave);
      expect(daveSplits).toEqual([1, 2]);

      const aliceSplits = contract.getUserSplits(alice);
      expect(aliceSplits).toEqual([3]);

      const bobSplits = contract.getUserSplits(bob);
      expect(bobSplits).toEqual([]);
    });
  });

  describe('Edge Cases', () => {
    it('should handle single recipient split', () => {
      const result = contract.createSplit(
        'Solo Split',
        [alice],
        [100],
        dave
      );

      expect(result.ok).toBe(1);
      
      const paymentResult = contract.sendToSplit(1, 500, 'ST1SENDER');
      expect(paymentResult.distributions).toEqual([
        { recipient: alice, share: 500 }
      ]);
    });

    it('should handle maximum recipients', () => {
      const recipients = Array.from({ length: 10 }, (_, i) => `ST1USER${i}`);
      const percentages = Array.from({ length: 10 }, () => 10); // 10% each

      const result = contract.createSplit(
        'Max Recipients',
        recipients,
        percentages,
        dave
      );

      expect(result.ok).toBe(1);
      
      const split = contract.getSplit(1);
      expect(split.recipients.length).toBe(10);
      expect(split.percentages.every(p => p === 10)).toBe(true);
    });
  });
});