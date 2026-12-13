import { taskMonthOrigin, taskMonthlyCounts, taskPeriod } from './task-period';

describe('monthly task accounting', () => {
  it('uses consecutive UTC periods including the end of a leap month and a year', () => {
    expect(taskPeriod('2028-02').dates).toEqual({ gte: new Date('2028-02-01'), lt: new Date('2028-03-01') });
    expect(taskPeriod('2026-12').dates).toEqual({ gte: new Date('2026-12-01'), lt: new Date('2027-01-01') });
    expect(() => taskPeriod('2026-13')).toThrow();
  });

  it('keeps a task in its original plan and counts its completion only in the month it happened', () => {
    const carryover = { monthlyPlanId: 'january', planMonth: '2027-01', createdAt: new Date('2027-01-10'),
      statusHistory: [{ createdAt: new Date('2027-02-01T00:00:00Z') }] };
    const free = { monthlyPlanId: null, planMonth: '2027-03', createdAt: new Date('2027-02-02'), statusHistory: [] };
    expect(taskMonthOrigin(carryover)).toBe('2027-01');
    expect(taskMonthOrigin(free)).toBe('2027-02');
    expect(taskMonthlyCounts([carryover], '2027-01')).toEqual({ total: 1, planned: 1, done: 0 });
    expect(taskMonthlyCounts([carryover, free], '2027-02')).toEqual({ total: 2, planned: 0, done: 1 });
  });
});
