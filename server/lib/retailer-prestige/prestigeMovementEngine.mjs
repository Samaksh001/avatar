export const DEFAULT_PROMOTION_CONFIRM_PERIODS = 2; 
export const DEFAULT_DEMOTION_GRACE_PERIODS = 2;

export function resolveMovement({
  calculatedTierKey, previousApprovedTierKey, tierOrderOf,
  prevConsecutiveNext = 0, prevConsecutiveBelow = 0,
  promotionConfirmPeriods = DEFAULT_PROMOTION_CONFIRM_PERIODS,
  demotionGracePeriods = DEFAULT_DEMOTION_GRACE_PERIODS,
  forceImmediateDemotion = false, 
  activeOverrideTierKey = null,
}) {
  if (activeOverrideTierKey) {
    return { approvedTierKey: activeOverrideTierKey, movement: 'Manually Overridden', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
  }
  if (!previousApprovedTierKey) {
    return { approvedTierKey: calculatedTierKey, movement: 'New', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
  }
  const calcOrder = tierOrderOf.get(calculatedTierKey) ?? 0;
  const prevOrder = tierOrderOf.get(previousApprovedTierKey) ?? 0;

  if (calcOrder === prevOrder) {
    return { approvedTierKey: previousApprovedTierKey, movement: 'Maintained', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
  }
  if (calcOrder > prevOrder) {
    const streak = prevConsecutiveNext + 1;
    if (streak >= promotionConfirmPeriods) {
      return { approvedTierKey: calculatedTierKey, movement: 'Promoted', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
    }
    return { approvedTierKey: previousApprovedTierKey, movement: 'Under Review', consecutivePeriodsNextTier: streak, consecutivePeriodsBelowTier: 0, effective: false };
  }
  if (forceImmediateDemotion) {
    return { approvedTierKey: calculatedTierKey, movement: 'Demoted', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
  }
  const streak = prevConsecutiveBelow + 1;
  if (streak >= demotionGracePeriods) {
    return { approvedTierKey: calculatedTierKey, movement: 'Demoted', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: 0, effective: true };
  }
  return { approvedTierKey: previousApprovedTierKey, movement: 'At Risk', consecutivePeriodsNextTier: 0, consecutivePeriodsBelowTier: streak, effective: false };
}
